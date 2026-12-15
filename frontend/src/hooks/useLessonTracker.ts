import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { MAX_EVENT_BATCH, postLessonEvents, sendLessonEventsOnExit } from "../api/learning";
import type { LessonEventIn, LessonEventType } from "../api/types";

/** Gửi sự kiện theo lô mỗi 15 giây (và ngay khi rời trang). */
const FLUSH_MS = 15_000;
/** Không thao tác 60 giây (và không đang phát video) thì coi là treo màn hình. */
const IDLE_MS = 60_000;
const IDLE_CHECK_MS = 5_000;
/** Giữ tối đa chừng này sự kiện khi mạng lỗi, cũ hơn thì bỏ. */
const MAX_QUEUE = 200;
const INPUT_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel"];

export interface LessonTracker {
  track: (type: LessonEventType, positionSec?: number, payload?: Record<string, unknown>) => void;
  /** Gửi ngay các sự kiện đang chờ (nếu đang gửi dở thì nối tiếp ngay sau khi xong). */
  flush: () => void;
  /** Gửi sự kiện hoàn thành bài học ngay và trả Promise để UI hiện trạng thái/lỗi. */
  complete: () => Promise<void>;
  /** Báo video đang phát: khi đó không tính treo màn hình. */
  setPlaying: (playing: boolean) => void;
}

/**
 * Ghi hành vi trên trang bài học: mở bài, rời tab, treo màn hình; trình phát video
 * gọi `track` cho phát, dừng, tua, xem hết. Kết quả trả về cập nhật tiến độ bài.
 */
export function useLessonTracker(lessonId: number): LessonTracker {
  const queryClient = useQueryClient();
  const activeLesson = useRef<number>(Number.NaN);
  const queue = useRef<LessonEventIn[]>([]);
  const sending = useRef(false);
  const flushAgain = useRef(false);
  const flushRef = useRef<() => void>(() => undefined);
  const playing = useRef(false);
  const openedFor = useRef<number | null>(null);

  const track = useCallback(
    (type: LessonEventType, positionSec?: number, payload?: Record<string, unknown>) => {
      const ev: LessonEventIn = { type, at: new Date().toISOString() };
      if (positionSec !== undefined) {
        ev.position_sec = Math.max(0, Math.floor(positionSec));
      }
      if (payload) {
        ev.payload = payload;
      }
      queue.current.push(ev);
      if (queue.current.length > MAX_QUEUE) {
        queue.current.splice(0, queue.current.length - MAX_QUEUE);
      }
    },
    []
  );

  const flush = useCallback(() => {
    if (!Number.isFinite(lessonId) || queue.current.length === 0) {
      return;
    }
    if (sending.current) {
      flushAgain.current = true;
      return;
    }
    const batch = queue.current.splice(0, MAX_EVENT_BATCH);
    sending.current = true;
    flushAgain.current = false;
    postLessonEvents(lessonId, batch)
      .then((progress) => {
        queryClient.setQueryData(["lesson-progress", lessonId], progress);
      })
      .catch(() => {
        // Chỉ hoàn trả hàng đợi nếu vẫn đang ở đúng bài học này (tránh lẫn sang bài mới)
        if (activeLesson.current === lessonId) {
          queue.current.unshift(...batch);
          if (queue.current.length > MAX_QUEUE) {
            queue.current.splice(0, queue.current.length - MAX_QUEUE);
          }
        }
      })
      .finally(() => {
        sending.current = false;
        if (flushAgain.current && queue.current.length > 0) {
          flushAgain.current = false;
          flushRef.current();
        }
      });
  }, [lessonId, queryClient]);

  const complete = useCallback(async () => {
    if (!Number.isFinite(lessonId)) {
      return;
    }
    const progress = await postLessonEvents(lessonId, [
      { type: "complete", at: new Date().toISOString() },
    ]);
    queryClient.setQueryData(["lesson-progress", lessonId], progress);
    void queryClient.invalidateQueries({ queryKey: ["profile"] });
    void queryClient.invalidateQueries({ queryKey: ["track-matrix"] });
    void queryClient.invalidateQueries({ queryKey: ["track-advice"] });
  }, [lessonId, queryClient]);

  const setPlaying = useCallback((value: boolean) => {
    playing.current = value;
  }, []);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    if (!Number.isFinite(lessonId)) {
      activeLesson.current = Number.NaN;
      return;
    }
    if (activeLesson.current !== lessonId) {
      queue.current = [];
      flushAgain.current = false;
      activeLesson.current = lessonId;
    }
    if (openedFor.current !== lessonId) {
      openedFor.current = lessonId;
      track("open");
      flush();
    }

    let lastInput = Date.now();
    let idleSince: number | null = null;
    let hiddenSince: number | null = null;

    const onInput = () => {
      lastInput = Date.now();
      if (idleSince !== null) {
        track("idle_end", undefined, { idle_ms: Date.now() - idleSince });
        idleSince = null;
      }
    };
    const checkIdle = () => {
      if (
        idleSince === null &&
        !playing.current &&
        document.visibilityState === "visible" &&
        Date.now() - lastInput >= IDLE_MS
      ) {
        idleSince = lastInput;
        track("idle_start");
      }
    };
    const exitFlush = () => {
      const pending = queue.current.splice(0);
      sendLessonEventsOnExit(lessonId, pending);
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        // Chốt trạng thái treo trước khi rời tab để không cộng dồn thời gian rời tab vào idle_ms
        if (idleSince !== null) {
          track("idle_end", undefined, { idle_ms: Date.now() - idleSince });
          idleSince = null;
        }
        hiddenSince = Date.now();
        track("focus_lost");
        exitFlush();
      } else if (hiddenSince !== null) {
        track("focus_back", undefined, { away_ms: Date.now() - hiddenSince });
        hiddenSince = null;
        lastInput = Date.now();
      }
    };

    INPUT_EVENTS.forEach((e) => window.addEventListener(e, onInput, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", exitFlush);
    const flushTimer = window.setInterval(flush, FLUSH_MS);
    const idleTimer = window.setInterval(checkIdle, IDLE_CHECK_MS);

    return () => {
      INPUT_EVENTS.forEach((e) => window.removeEventListener(e, onInput));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", exitFlush);
      window.clearInterval(flushTimer);
      window.clearInterval(idleTimer);
      exitFlush();
      void queryClient.invalidateQueries({ queryKey: ["lesson-progress", lessonId] });
    };
  }, [lessonId, track, flush, queryClient]);

  return useMemo(() => ({ track, flush, complete, setPlaying }), [track, flush, complete, setPlaying]);
}
