import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { MAX_EVENT_BATCH } from "../api/client";
import {
  invalidateSessionRelated,
  postSessionEvents,
  sendSessionEventsOnExit,
} from "../api/practice";
import type { SessionEventIn, SessionEventType } from "../api/types";

/** Gửi sự kiện theo lô mỗi 15 giây (và ngay khi ẩn tab / rời trang). */
const FLUSH_MS = 15_000;
/** Không thao tác 60 giây thì coi là treo màn hình. */
const IDLE_MS = 60_000;
const IDLE_CHECK_MS = 5_000;
const MAX_QUEUE = 200;
const INPUT_EVENTS = ["mousemove", "mousedown", "keydown", "scroll", "touchstart", "wheel"];

export interface PracticeTracker {
  /** Ghi nhận mở gợi ý (chỉ gửi 1 sự kiện hint_open cho mỗi câu trong phiên). */
  trackHint: (questionId: number) => void;
  /** Xả toàn bộ hàng đợi trước khi nộp/dừng phiên; dừng gửi thêm nếu server đã đóng phiên. */
  flushBeforeFinish: () => Promise<void>;
  /** Ngưng hẳn tracker sau khi phiên đóng (tránh gửi thêm khi rời trang). */
  stop: () => void;
  /** Cho phép tiếp tục nếu yêu cầu đóng phiên thất bại do lỗi mạng tạm thời. */
  resume: () => void;
}

interface UsePracticeTrackerOptions {
  sessionId: number;
  courseId: number | undefined;
  activeQuestionId: number | null;
  enabled: boolean;
  onIdleChange?: (idle: boolean, sinceMs: number | null) => void;
  onSessionClosed?: () => void;
}

/**
 * Theo dõi rời tab, treo màn hình và mở gợi ý trong một phiên làm bài đang mở.
 * Tắt ngay khi phiên đóng hoặc server báo 409/403 để tránh bắn request muộn.
 */
export function usePracticeTracker({
  sessionId,
  courseId,
  activeQuestionId,
  enabled,
  onIdleChange,
  onSessionClosed,
}: UsePracticeTrackerOptions): PracticeTracker {
  const queryClient = useQueryClient();
  const queue = useRef<SessionEventIn[]>([]);
  const sending = useRef(false);
  const inFlight = useRef<Promise<void> | null>(null);
  const flushAgain = useRef(false);
  const flushRef = useRef<() => void>(() => undefined);
  const stopped = useRef(false);
  const paused = useRef(false);
  const hintSentFor = useRef<Set<number>>(new Set());

  const activeQuestionRef = useRef<number | null>(activeQuestionId);
  const onIdleChangeRef = useRef(onIdleChange);
  const onSessionClosedRef = useRef(onSessionClosed);

  useEffect(() => {
    activeQuestionRef.current = activeQuestionId;
  }, [activeQuestionId]);

  useEffect(() => {
    onIdleChangeRef.current = onIdleChange;
  }, [onIdleChange]);

  useEffect(() => {
    onSessionClosedRef.current = onSessionClosed;
  }, [onSessionClosed]);

  const stop = useCallback(() => {
    stopped.current = true;
    paused.current = true;
    queue.current = [];
    flushAgain.current = false;
    onIdleChangeRef.current?.(false, null);
  }, []);

  const resume = useCallback(() => {
    if (!stopped.current) {
      paused.current = false;
    }
  }, []);

  const handleClosedError = useCallback(
    (err: unknown): boolean => {
      const code = axios.isAxiosError(err) ? err.response?.status : undefined;
      if (code === 409 || code === 403) {
        stop();
        invalidateSessionRelated(queryClient, sessionId, courseId);
        onSessionClosedRef.current?.();
        return true;
      }
      return false;
    },
    [courseId, queryClient, sessionId, stop]
  );

  const enqueue = useCallback(
    (
      type: SessionEventType,
      questionId?: number | null,
      payload?: Record<string, unknown>,
      at?: Date
    ) => {
      if (!enabled || stopped.current || paused.current) {
        return;
      }
      const ev: SessionEventIn = {
        type,
        at: (at ?? new Date()).toISOString(),
      };
      const qid = questionId !== undefined ? questionId : activeQuestionRef.current;
      if (qid !== null) {
        ev.question_id = qid;
      }
      if (payload) {
        ev.payload = payload;
      }
      queue.current.push(ev);
      if (queue.current.length > MAX_QUEUE) {
        queue.current.splice(0, queue.current.length - MAX_QUEUE);
      }
    },
    [enabled]
  );

  const flush = useCallback(() => {
    if (!enabled || stopped.current || queue.current.length === 0) {
      return;
    }
    if (sending.current) {
      flushAgain.current = true;
      return;
    }
    const batch = queue.current.splice(0, MAX_EVENT_BATCH);
    sending.current = true;
    flushAgain.current = false;
    const req = postSessionEvents(sessionId, batch)
      .catch((err) => {
        if (!handleClosedError(err) && !stopped.current) {
          queue.current.unshift(...batch);
          if (queue.current.length > MAX_QUEUE) {
            queue.current.splice(0, queue.current.length - MAX_QUEUE);
          }
        }
      })
      .finally(() => {
        sending.current = false;
        inFlight.current = null;
        if (flushAgain.current && queue.current.length > 0 && !stopped.current && !paused.current) {
          flushAgain.current = false;
          flushRef.current();
        }
      });
    inFlight.current = req;
  }, [enabled, handleClosedError, sessionId]);

  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  const trackHint = useCallback(
    (questionId: number) => {
      if (!enabled || stopped.current || hintSentFor.current.has(questionId)) {
        return;
      }
      hintSentFor.current.add(questionId);
      enqueue("hint_open", questionId);
      flush();
    },
    [enabled, enqueue, flush]
  );

  const flushBeforeFinish = useCallback(async () => {
    paused.current = true;
    if (inFlight.current) {
      await inFlight.current;
    }
    if (!enabled || stopped.current || queue.current.length === 0) {
      return;
    }
    while (queue.current.length > 0 && !stopped.current) {
      const batch = queue.current.splice(0, MAX_EVENT_BATCH);
      try {
        await postSessionEvents(sessionId, batch);
      } catch (err) {
        if (handleClosedError(err)) {
          return;
        }
        // Không chặn việc nộp bài chỉ vì một lô sự kiện lỗi mạng
        return;
      }
    }
  }, [enabled, handleClosedError, sessionId]);

  useEffect(() => {
    if (!enabled || !Number.isFinite(sessionId) || sessionId <= 0) {
      return;
    }
    stopped.current = false;
    paused.current = false;
    queue.current = [];
    flushAgain.current = false;
    hintSentFor.current = new Set();

    let lastInput = Date.now();
    let idleSince: number | null = null;
    let hiddenSince: number | null = null;

    const exitFlush = () => {
      if (stopped.current || queue.current.length === 0) {
        return;
      }
      const pending = queue.current.splice(0);
      sendSessionEventsOnExit(sessionId, pending);
    };

    const endIdle = () => {
      if (idleSince !== null) {
        enqueue("idle_end", undefined, { idle_ms: Date.now() - idleSince });
        idleSince = null;
        onIdleChangeRef.current?.(false, null);
      }
    };

    const onInput = () => {
      lastInput = Date.now();
      endIdle();
    };

    const checkIdle = () => {
      if (
        !stopped.current &&
        !paused.current &&
        idleSince === null &&
        document.visibilityState === "visible" &&
        Date.now() - lastInput >= IDLE_MS
      ) {
        idleSince = lastInput;
        enqueue("idle_start", undefined, undefined, new Date(idleSince));
        onIdleChangeRef.current?.(true, idleSince);
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        endIdle();
        hiddenSince = Date.now();
        enqueue("focus_lost");
        exitFlush();
      } else if (hiddenSince !== null) {
        enqueue("focus_back", undefined, { away_ms: Date.now() - hiddenSince });
        hiddenSince = null;
        lastInput = Date.now();
        flush();
      }
    };

    INPUT_EVENTS.forEach((ev) => window.addEventListener(ev, onInput, { passive: true }));
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", exitFlush);
    const flushTimer = window.setInterval(flush, FLUSH_MS);
    const idleTimer = window.setInterval(checkIdle, IDLE_CHECK_MS);

    return () => {
      INPUT_EVENTS.forEach((ev) => window.removeEventListener(ev, onInput));
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", exitFlush);
      window.clearInterval(flushTimer);
      window.clearInterval(idleTimer);
      exitFlush();
    };
  }, [enabled, enqueue, flush, sessionId]);

  return useMemo(
    () => ({ trackHint, flushBeforeFinish, stop, resume }),
    [trackHint, flushBeforeFinish, stop, resume]
  );
}
