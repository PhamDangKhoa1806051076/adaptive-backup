import { useCallback, useEffect, useRef, useState } from "react";

const MAX_TIME_MS = 3_600_000;

export interface QuestionDraft {
  selectedOptionId: number | null;
  answerChanges: number;
  usedHint: boolean;
  hintVisible: boolean;
}

const EMPTY_DRAFT: QuestionDraft = {
  selectedOptionId: null,
  answerChanges: 0,
  usedHint: false,
  hintVisible: false,
};

interface UseQuestionDraftsOptions {
  activeQuestionId: number | null;
  isActiveAnswered: boolean;
  enabled: boolean;
  isIdle: boolean;
  idleSinceMs: number | null;
}

/**
 * Giữ lựa chọn nháp, số lần đổi đáp án, trạng thái xem gợi ý và đồng hồ chủ động
 * cho từng câu chưa trả lời. Thời gian tự tạm dừng khi ẩn tab hoặc treo máy.
 */
export function useQuestionDrafts({
  activeQuestionId,
  isActiveAnswered,
  enabled,
  isIdle,
  idleSinceMs,
}: UseQuestionDraftsOptions) {
  const [drafts, setDrafts] = useState<Record<number, QuestionDraft>>({});
  const [visible, setVisible] = useState(
    () => typeof document === "undefined" || document.visibilityState === "visible"
  );

  // Chỉ đọc/ghi timingRef trong effect và handler (không đọc khi render)
  const timingRef = useRef<{
    questionId: number | null;
    activeSince: number | null;
    elapsed: Record<number, number>;
  }>({
    questionId: null,
    activeSince: null,
    elapsed: {},
  });

  useEffect(() => {
    const onVisibility = () => {
      setVisible(document.visibilityState === "visible");
    };
    document.addEventListener("visibilitychange", onVisibility);
    return () => document.removeEventListener("visibilitychange", onVisibility);
  }, []);

  const commitTiming = useCallback((stopAtMs?: number) => {
    const t = timingRef.current;
    if (t.questionId !== null && t.activeSince !== null) {
      const end = stopAtMs ?? Date.now();
      const delta = Math.max(0, end - t.activeSince);
      t.elapsed[t.questionId] = (t.elapsed[t.questionId] ?? 0) + delta;
    }
    t.activeSince = null;
  }, []);

  const shouldTick =
    enabled && activeQuestionId !== null && !isActiveAnswered && visible && !isIdle;

  useEffect(() => {
    // Nếu vừa chuyển sang treo máy, cắt mốc dừng tại thời điểm ngừng thao tác
    commitTiming(isIdle && idleSinceMs !== null ? idleSinceMs : undefined);
    if (shouldTick && activeQuestionId !== null) {
      timingRef.current.questionId = activeQuestionId;
      timingRef.current.activeSince = Date.now();
    } else {
      timingRef.current.questionId = null;
    }
  }, [activeQuestionId, commitTiming, idleSinceMs, isIdle, shouldTick]);

  const getDraft = useCallback(
    (questionId: number): QuestionDraft => drafts[questionId] ?? EMPTY_DRAFT,
    [drafts]
  );

  const selectOption = useCallback((questionId: number, optionId: number) => {
    setDrafts((prev) => {
      const cur = prev[questionId] ?? EMPTY_DRAFT;
      if (cur.selectedOptionId === optionId) {
        return prev;
      }
      const changed = cur.selectedOptionId !== null;
      return {
        ...prev,
        [questionId]: {
          ...cur,
          selectedOptionId: optionId,
          answerChanges: changed ? cur.answerChanges + 1 : cur.answerChanges,
        },
      };
    });
  }, []);

  const toggleHint = useCallback(
    (questionId: number): boolean => {
      const current = drafts[questionId] ?? EMPTY_DRAFT;
      const nextVisible = !current.hintVisible;
      const openedFirstTime = nextVisible && !current.usedHint;
      setDrafts((prev) => {
        const cur = prev[questionId] ?? EMPTY_DRAFT;
        const visibleAfter = !cur.hintVisible;
        return {
          ...prev,
          [questionId]: {
            ...cur,
            hintVisible: visibleAfter,
            usedHint: cur.usedHint || visibleAfter,
          },
        };
      });
      return openedFirstTime;
    },
    [drafts]
  );

  const readTimeSpentMs = useCallback((questionId: number): number => {
    const t = timingRef.current;
    if (t.questionId === questionId && t.activeSince !== null) {
      const now = Date.now();
      t.elapsed[questionId] = (t.elapsed[questionId] ?? 0) + Math.max(0, now - t.activeSince);
      t.activeSince = now;
    }
    const total = t.elapsed[questionId] ?? 0;
    return Math.max(0, Math.min(MAX_TIME_MS, Math.round(total)));
  }, []);

  return {
    getDraft,
    selectOption,
    toggleHint,
    readTimeSpentMs,
  };
}
