import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { postLessonEvents, sendLessonEventsOnExit } from "../api/learning";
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
  /** Gửi ngay các sự kiện đang chờ. */
  flush: () => void;
  /** Báo video đang phát: khi đó không tính treo màn hình. */
  setPlaying: (playing: boolean) => void;
}

/**
 * Ghi hành vi trên trang bài học: mở bài, rời tab, treo màn hình; trình phát video
 * gọi `track` cho phát, dừng, tua, xem hết. Kết quả trả về cập nhật tiến độ bài.
 */
export function useLessonTracker(lessonId: number): LessonTracker {
  const queryClient = useQueryClient();
  const queue = useRef<LessonEventIn[]>([]);
  const sending = useRef(false);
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
    if (!Number.isFinite(lessonId) || sending.current || queue.current.length === 0) {
      return;
    }
    const batch = queue.current.splice(0, 50);
    sending.current = true;
    postLessonEvents(lessonId, batch)
      .then((progress) => {
        queryClient.setQueryData(["lesson-progress", lessonId], progress);
      })
      .catch(() => {
        // Mạng lỗi: trả lại hàng đợi để gửi lần sau
        queue.current.unshift(...batch);
      })
      .finally(() => {
        sending.current = false;
      });
  }, [lessonId, queryClient]);

  const setPlaying = useCallback((value: boolean) => {
    playing.current = value;
  }, []);

  useEffect(() => {
    if (!Number.isFinite(lessonId)) {
      return;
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

  return useMemo(() => ({ track, flush, setPlaying }), [track, flush, setPlaying]);
}
