import { useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { useCourse } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import {
  invalidateSessionRelated,
  useFinishSession,
  usePracticeSession,
  useSubmitAnswer,
} from "../api/practice";
import type {
  CourseDetailOut,
  QuestionOut,
  SessionOut,
  SessionSummaryOut,
} from "../api/types";
import { IconCheck, IconChevronLeft, IconPanelToggle } from "../components/Icons";
import { PassageBlock } from "../components/PassageBlock";
import { QuestionText } from "../components/QuestionText";
import { FinishConfirmDialog, type FinishDialogMode } from "../components/PracticeDialogs";
import { SessionSummaryReview } from "../components/SessionSummaryReview";
import {
  DIFFICULTY_LABEL,
  describeSession,
  findLessonForSkill,
  findSkillInCourse,
} from "../components/practiceMeta";
import { usePanelCollapsed } from "../hooks/usePanelCollapsed";
import { usePracticeTracker } from "../hooks/usePracticeTracker";
import { useQuestionDrafts } from "../hooks/useQuestionDrafts";

const LETTER_KEYS: Record<string, number> = {
  a: 0,
  b: 1,
  c: 2,
  d: 3,
  "1": 0,
  "2": 1,
  "3": 2,
  "4": 3,
};

function OptionButton({
  label,
  content,
  isSelected,
  isCorrect,
  isWrongPicked,
  isAnswered,
  onSelect,
}: {
  label: string;
  content: string;
  isSelected: boolean;
  isCorrect: boolean;
  isWrongPicked: boolean;
  isAnswered: boolean;
  onSelect: () => void;
}) {
  let rowCls = "liquid-glass-surface text-ink hover:border-brand/50";
  let badgeCls = "bg-white/90 text-ink shadow-2xs";
  let tagText: string | null = null;
  let tagCls = "";

  if (isAnswered) {
    if (isCorrect) {
      rowCls = "border-ok/45 bg-[#E8F4EF]/85 text-ink shadow-xs";
      badgeCls = "bg-ok text-white";
      tagText = "Đáp án đúng";
      tagCls = "text-ok";
    } else if (isWrongPicked) {
      rowCls = "border-warn/45 bg-[#FCF1EB]/90 text-ink shadow-xs";
      badgeCls = "bg-warn text-white";
      tagText = "Bạn chọn";
      tagCls = "text-warn";
    } else {
      rowCls = "border-white/70 bg-white/45 text-muted";
      badgeCls = "bg-white/70 text-muted";
    }
  } else if (isSelected) {
    rowCls = "border-brand bg-brand-soft/85 text-ink shadow-[0_8px_20px_-10px_rgb(117_97_231/0.45)]";
    badgeCls = "bg-brand text-white";
  }

  return (
    <button
      type="button"
      disabled={isAnswered}
      aria-pressed={!isAnswered ? isSelected : undefined}
      onClick={onSelect}
      className={`flex w-full items-center justify-between gap-3 rounded-[16px] border px-4 py-3.5 text-left transition ${rowCls} ${
        isAnswered ? "cursor-default" : "cursor-pointer"
      }`}
    >
      <span className="flex min-w-0 flex-1 items-center gap-3.5">
        <span
          className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-medium ${badgeCls}`}
        >
          {isAnswered && isCorrect ? <IconCheck size={14} /> : label}
        </span>
        <span className="min-w-0 break-words text-[15px] leading-snug whitespace-pre-line">
          {content}
        </span>
      </span>
      {tagText && <span className={`shrink-0 text-[12px] font-medium ${tagCls}`}>{tagText}</span>}
    </button>
  );
}

function InlineExplanation({ question }: { question: QuestionOut }) {
  const res = question.result;
  if (!res) {
    return null;
  }
  const correctOpt = res.options.find((o) => o.id === res.correct_option_id);

  let statusPill = { label: "Chưa đúng", cls: "bg-[#FCF1EB] text-warn" };
  if (res.is_correct) {
    statusPill = { label: "Chính xác", cls: "bg-[#E8F4EF] text-ok" };
  } else if (res.selected_option_id === null) {
    statusPill = { label: "Đã bỏ qua", cls: "bg-[#FCF1EB] text-warn" };
  }

  return (
    <div className="liquid-glass-surface mt-6 space-y-4 rounded-[20px] p-5">
      <div className="flex flex-wrap items-center gap-2.5">
        <span className={`rounded-full px-3 py-1 text-[12px] font-medium ${statusPill.cls}`}>
          {statusPill.label}
        </span>
        {correctOpt && (
          <span className="text-[13px] text-ink-2">Đáp án đúng là {correctOpt.label}.</span>
        )}
      </div>

      {res.is_rapid_guess && (
        <p className="rounded-[12px] bg-[#FCF1EB] px-3.5 py-2.5 text-[12px] text-warn">
          Bạn trả lời dưới 3 giây — hệ thống đánh dấu là trả lời quá nhanh và không tính vào tỉ lệ
          đúng năng lực.
        </p>
      )}

      <div className="rounded-[14px] bg-page px-4 py-3.5 text-[13px] leading-relaxed text-ink-2 whitespace-pre-line">
        <span className="font-medium text-ink">Lời giải: </span>
        {res.explanation}
      </div>

      <div>
        <p className="eyebrow text-[11px] text-muted">Vì sao từng phương án đúng / sai</p>
        <ul className="mt-2.5 space-y-2 text-[13px] leading-relaxed">
          {res.options.map((o) => {
            const isPicked = res.selected_option_id === o.id;
            const tone = o.is_correct
              ? "text-ok"
              : isPicked
                ? "text-warn"
                : "text-ink-2";
            return (
              <li key={o.id} className={tone}>
                <span className="font-medium">
                  {o.label}. {o.content}
                </span>{" "}
                — <span className="text-muted">{o.rationale}</span>
              </li>
            );
          })}
        </ul>
      </div>
    </div>
  );
}

function ActiveSessionWorkspace({
  session,
  course,
  onCompleted,
}: {
  session: SessionOut;
  course: CourseDetailOut | undefined;
  onCompleted: (summary: SessionSummaryOut) => void;
}) {
  const queryClient = useQueryClient();
  const [pickedPosition, setPickedPosition] = useState<number | null>(null);
  const [finishDialog, setFinishDialog] = useState<FinishDialogMode | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [idleState, setIdleState] = useState<{ idle: boolean; sinceMs: number | null }>({
    idle: false,
    sinceMs: null,
  });

  const submitAnswer = useSubmitAnswer(session.id, session.course_id);
  const finishSession = useFinishSession(session.id, session.course_id);
  const [railCollapsed, toggleRail] = usePanelCollapsed("luma_session_rail_collapsed");

  const activeIndex = (() => {
    if (session.questions.length === 0) {
      return 0;
    }
    if (pickedPosition !== null) {
      const idx = session.questions.findIndex((q) => q.position === pickedPosition);
      if (idx >= 0) {
        return idx;
      }
    }
    const firstOpen = session.questions.findIndex((q) => q.result === null);
    return firstOpen >= 0 ? firstOpen : 0;
  })();

  const activeQuestion = session.questions[activeIndex] ?? null;

  const handleIdleChange = useCallback((idle: boolean, sinceMs: number | null) => {
    setIdleState({ idle, sinceMs });
  }, []);

  const handleServerClosed = useCallback(() => {
    setFinishDialog(null);
    setActionError("Phiên làm bài đã kết thúc hoặc hết hạn.");
  }, []);

  const tracker = usePracticeTracker({
    sessionId: session.id,
    courseId: session.course_id,
    activeQuestionId: activeQuestion?.id ?? null,
    enabled: true,
    onIdleChange: handleIdleChange,
    onSessionClosed: handleServerClosed,
  });

  const drafts = useQuestionDrafts({
    activeQuestionId: activeQuestion?.id ?? null,
    isActiveAnswered: activeQuestion?.result !== null,
    enabled: true,
    isIdle: idleState.idle,
    idleSinceMs: idleState.sinceMs,
  });

  const handleSubmitCurrent = useCallback(
    async (selectedOptionId: number | null) => {
      if (!activeQuestion || activeQuestion.result || submitAnswer.isPending) {
        return;
      }
      setActionError(null);
      const draft = drafts.getDraft(activeQuestion.id);
      const timeSpentMs = drafts.readTimeSpentMs(activeQuestion.id);
      setPickedPosition(activeQuestion.position);

      try {
        await submitAnswer.mutateAsync({
          question_id: activeQuestion.id,
          selected_option_id: selectedOptionId,
          time_spent_ms: timeSpentMs,
          answer_changes: draft.answerChanges,
          used_hint: draft.usedHint,
        });
      } catch (err) {
        if (axios.isAxiosError(err)) {
          const code = err.response?.status;
          const detail = (err.response?.data as { detail?: unknown } | undefined)?.detail;
          if (code === 403 || (code === 409 && detail !== "Câu này đã được trả lời")) {
            tracker.stop();
          }
        }
        setActionError(extractApiErrorMessage(err, "Không lưu được câu trả lời."));
      }
    },
    [activeQuestion, drafts, submitAnswer, tracker]
  );

  const executeFinish = useCallback(
    async (reason: "submitted" | "abandoned") => {
      if (finishSession.isPending) {
        return;
      }
      setActionError(null);
      await tracker.flushBeforeFinish();
      try {
        const summary = await finishSession.mutateAsync(reason);
        tracker.stop();
        setFinishDialog(null);
        onCompleted(summary);
      } catch (err) {
        const status = axios.isAxiosError(err) ? err.response?.status : undefined;
        if (status === 409 || status === 403) {
          tracker.stop();
          setFinishDialog(null);
          invalidateSessionRelated(queryClient, session.id, session.course_id);
        } else {
          tracker.resume();
        }
        setActionError(extractApiErrorMessage(err, "Không hoàn thành được phiên làm bài."));
      }
    },
    [finishSession, onCompleted, queryClient, session.course_id, session.id, tracker]
  );

  const goNextQuestion = useCallback(() => {
    if (!activeQuestion) {
      return;
    }
    if (activeIndex < session.questions.length - 1) {
      setPickedPosition(session.questions[activeIndex + 1].position);
      return;
    }
    const firstOpen = session.questions.find((q) => q.result === null);
    if (firstOpen) {
      setPickedPosition(firstOpen.position);
      return;
    }
    void executeFinish("submitted");
  }, [activeIndex, activeQuestion, executeFinish, session.questions]);

  // Giữ handler mới nhất trong ref để listener phím tắt không cần đăng ký lại liên tục
  const keyActionRef = useRef<(e: KeyboardEvent) => void>(() => undefined);
  useEffect(() => {
    keyActionRef.current = (e: KeyboardEvent) => {
      if (finishDialog !== null || submitAnswer.isPending || finishSession.isPending) {
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey) {
        return;
      }
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (!activeQuestion) {
        return;
      }
      const key = e.key.toLowerCase();
      if (activeQuestion.result === null && key in LETTER_KEYS) {
        const opt = activeQuestion.options[LETTER_KEYS[key]];
        if (opt) {
          e.preventDefault();
          drafts.selectOption(activeQuestion.id, opt.id);
        }
        return;
      }
      if (e.key === "Enter") {
        if (activeQuestion.result === null) {
          const picked = drafts.getDraft(activeQuestion.id).selectedOptionId;
          if (picked !== null) {
            e.preventDefault();
            void handleSubmitCurrent(picked);
          }
        } else if (activeIndex < session.questions.length - 1) {
          e.preventDefault();
          goNextQuestion();
        }
      }
    };
  });

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => keyActionRef.current(e);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  if (!activeQuestion) {
    return (
      <section className="rounded-[22px] bg-white px-6 py-10 text-center text-[14px] text-muted">
        Phiên làm bài chưa có câu hỏi nào.
      </section>
    );
  }

  const info = describeSession(session, course);
  const draft = drafts.getDraft(activeQuestion.id);
  const isAnswered = activeQuestion.result !== null;
  const activeSkill = findSkillInCourse(course, activeQuestion.skill_id);
  const relatedLesson = findLessonForSkill(course, activeQuestion.skill_id);
  const answeredCount = session.questions.filter((q) => q.result !== null).length;
  const correctCount = session.questions.filter((q) => q.result?.is_correct).length;
  const wrongCount = answeredCount - correctCount;
  const unansweredCount = session.questions.length - answeredCount;
  const hasMoreAhead = activeIndex < session.questions.length - 1;
  const firstOpenOutside = session.questions.find(
    (q) => q.result === null && q.id !== activeQuestion.id
  );

  const backHref = session.lesson_id
    ? `/bai-hoc/${session.lesson_id}`
    : `/luyen-tap?khoa=${session.course_id}`;
  const backLabel = session.lesson_id ? "Quay lại bài học" : "Quay lại Luyện tập";

  return (
    <div className="mx-auto max-w-[1200px] space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <Link
            to={backHref}
            className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
          >
            <IconChevronLeft size={16} /> {backLabel}
          </Link>
          <h1 className="mt-1.5 text-[22px] font-medium tracking-[-0.01em] text-ink">
            {info.title}
          </h1>
          {course && <p className="mt-0.5 text-[13px] text-muted">{course.title}</p>}
        </div>
        <span className="text-[13px] font-medium text-ink">
          Đã trả lời {answeredCount} / {session.questions.length} câu
        </span>
      </div>

      <div
        className={`grid gap-6 ${
          railCollapsed
            ? "xl:grid-cols-[minmax(0,1fr)_68px]"
            : "xl:grid-cols-[minmax(0,1fr)_300px]"
        }`}
      >
        {/* Cột trái: câu hỏi đang làm */}
        <section className="liquid-glass-card min-w-0 rounded-[24px] px-4 py-5 sm:px-8 sm:py-6">
          <div className="h-[4px] w-full overflow-hidden rounded-full bg-track">
            <div
              className="h-full rounded-full bg-brand transition-all duration-200"
              style={{
                width: `${session.questions.length ? (answeredCount / session.questions.length) * 100 : 0}%`,
              }}
            />
          </div>

          <div className="mt-5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2.5">
              <span className="text-[13px] font-medium text-ink">
                Câu {activeQuestion.position} / {session.questions.length}
              </span>
              <span className="rounded-full bg-page px-2.5 py-0.5 text-[11px] font-medium text-muted">
                {DIFFICULTY_LABEL[activeQuestion.difficulty] ?? `Mức ${activeQuestion.difficulty}`}
              </span>
              {activeSkill && (
                <span className="text-[12px] text-muted">· {activeSkill.name}</span>
              )}
            </div>
            {!isAnswered && (
              <button
                type="button"
                onClick={() => {
                  const firstOpen = drafts.toggleHint(activeQuestion.id);
                  if (firstOpen) {
                    tracker.trackHint(activeQuestion.id);
                  }
                }}
                className="text-[12px] font-medium text-brand-ink hover:underline"
              >
                {draft.hintVisible ? "Ẩn gợi ý" : "Xem gợi ý"}
              </button>
            )}
          </div>

          {!isAnswered && draft.hintVisible && (
            <div className="mt-3 rounded-[14px] bg-brand-tint px-4 py-3 text-[13px] leading-relaxed text-ink-2">
              <p className="font-medium text-brand-ink">
                Kỹ năng đang kiểm tra: {activeSkill?.name ?? "Kiến thức trọng tâm"}
              </p>
              <p className="mt-1">
                {activeSkill?.description ??
                  "Đọc kỹ ngữ cảnh câu hỏi và loại trừ các phương án không đúng dạng hoặc sai điều kiện."}
              </p>
              {relatedLesson && (
                <Link
                  to={`/bai-hoc/${relatedLesson.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-1.5 inline-block text-[12px] font-medium text-brand-ink underline"
                >
                  Mở bài học “{relatedLesson.title}” trong tab mới
                </Link>
              )}
            </div>
          )}

          {activeQuestion.passage && (
            <PassageBlock content={activeQuestion.passage} className="mt-4" />
          )}

          <QuestionText
            content={activeQuestion.content}
            className="mt-5 text-[17px] font-medium leading-[1.6] text-ink"
          />

          <div className="mt-5 space-y-2.5">
            {activeQuestion.options.map((opt) => {
              const res = activeQuestion.result;
              const isSelected = res
                ? res.selected_option_id === opt.id
                : draft.selectedOptionId === opt.id;
              const isCorrect = Boolean(res && res.correct_option_id === opt.id);
              const isWrongPicked = Boolean(
                res && res.selected_option_id === opt.id && !res.is_correct
              );

              return (
                <OptionButton
                  key={opt.id}
                  label={opt.label}
                  content={opt.content}
                  isSelected={isSelected}
                  isCorrect={isCorrect}
                  isWrongPicked={isWrongPicked}
                  isAnswered={isAnswered}
                  onSelect={() => drafts.selectOption(activeQuestion.id, opt.id)}
                />
              );
            })}
          </div>

          <InlineExplanation question={activeQuestion} />

          {actionError && <p className="mt-4 text-[13px] text-warn">{actionError}</p>}

          <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5">
            <button
              type="button"
              disabled={activeIndex === 0}
              onClick={() => setPickedPosition(session.questions[activeIndex - 1].position)}
              className="h-[40px] rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page disabled:cursor-not-allowed disabled:opacity-40"
            >
              Câu trước
            </button>

            <div className="flex flex-wrap items-center gap-2.5">
              {!isAnswered ? (
                <>
                  <button
                    type="button"
                    disabled={submitAnswer.isPending}
                    onClick={() => void handleSubmitCurrent(null)}
                    className="h-[40px] rounded-full px-4 text-[13px] text-muted hover:bg-page hover:text-ink disabled:opacity-50"
                  >
                    Bỏ qua câu
                  </button>
                  <button
                    type="button"
                    disabled={draft.selectedOptionId === null || submitAnswer.isPending}
                    onClick={() => void handleSubmitCurrent(draft.selectedOptionId)}
                    className="inline-flex h-[40px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/40"
                  >
                    {submitAnswer.isPending ? "Đang kiểm tra..." : "Kiểm tra đáp án"}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  disabled={finishSession.isPending}
                  onClick={goNextQuestion}
                  className="inline-flex h-[40px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black disabled:opacity-50"
                >
                  {hasMoreAhead
                    ? "Câu tiếp theo"
                    : firstOpenOutside
                      ? "Về câu chưa làm"
                      : finishSession.isPending
                        ? "Đang nộp bài..."
                        : "Nộp bài"}
                </button>
              )}
            </div>
          </div>
        </section>

        {/* Cột phải: điều hướng câu hỏi & nộp bài */}
        <aside className="min-w-0 space-y-4">
          {railCollapsed ? (
            <section className="liquid-glass-card rounded-[24px] xl:sticky xl:top-6">
              {/* Desktop: thanh dọc thu gọn */}
              <div className="hidden flex-col items-center gap-4 px-2 py-5 xl:flex">
                <button
                  type="button"
                  onClick={toggleRail}
                  aria-expanded={false}
                  aria-label="Mở danh sách câu"
                  title="Mở danh sách câu"
                  className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-page hover:text-ink"
                >
                  <IconPanelToggle side="right" size={18} />
                </button>
                <button
                  type="button"
                  onClick={toggleRail}
                  title={`Đã trả lời ${answeredCount}/${session.questions.length} câu`}
                  className="rounded-full bg-brand-soft px-2 py-1 text-[11px] font-medium text-brand-ink transition hover:brightness-95"
                >
                  {answeredCount}/{session.questions.length}
                </button>
                <button
                  type="button"
                  disabled={finishSession.isPending}
                  onClick={() => {
                    setActionError(null);
                    if (unansweredCount > 0) {
                      setFinishDialog("submit_partial");
                    } else {
                      void executeFinish("submitted");
                    }
                  }}
                  title="Nộp bài"
                  className="h-9 w-12 rounded-full bg-ink text-[11px] font-medium text-white hover:bg-black disabled:opacity-50"
                >
                  Nộp
                </button>
              </div>

              {/* Mobile / tablet: thanh ngang thu gọn 1 dòng */}
              <div className="flex items-center justify-between gap-3 px-4 py-3.5 xl:hidden">
                <div className="min-w-0">
                  <p className="text-[15px] font-medium text-ink">Danh sách câu</p>
                  <p className="text-[12px] text-muted">
                    Đã trả lời {answeredCount}/{session.questions.length} câu
                  </p>
                </div>
                <button
                  type="button"
                  onClick={toggleRail}
                  aria-expanded={false}
                  aria-label="Mở danh sách câu"
                  className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-page px-3.5 text-[12px] font-medium text-ink hover:bg-brand-soft hover:text-brand-ink"
                >
                  <IconPanelToggle side="right" size={16} />
                  Mở
                </button>
              </div>
            </section>
          ) : (
            <section className="liquid-glass-card rounded-[24px] px-5 py-5 xl:sticky xl:top-6">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-[15px] font-medium text-ink">Danh sách câu</h2>
                <button
                  type="button"
                  onClick={toggleRail}
                  aria-expanded={true}
                  aria-label="Thu gọn danh sách câu"
                  title="Thu gọn danh sách câu"
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-page hover:text-ink"
                >
                  <IconPanelToggle side="right" size={18} />
                </button>
              </div>
              <div className="mt-3.5 grid grid-cols-5 gap-2">
                {session.questions.map((q, idx) => {
                  const current = idx === activeIndex;
                  let tone = "bg-page text-ink hover:bg-brand-soft";
                  if (q.result) {
                    tone = q.result.is_correct
                      ? "bg-[#E8F4EF] text-ok"
                      : "bg-[#FCF1EB] text-warn";
                  }
                  return (
                    <button
                      key={q.id}
                      type="button"
                      aria-current={current ? "step" : undefined}
                      onClick={() => setPickedPosition(q.position)}
                      className={`h-10 rounded-[12px] text-[13px] font-medium transition ${tone} ${
                        current ? "ring-2 ring-brand ring-offset-1" : ""
                      }`}
                    >
                      {q.position}
                    </button>
                  );
                })}
              </div>

              <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] text-muted">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-ok" />
                  Đúng ({correctCount})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-warn" />
                  Sai/Bỏ ({wrongCount})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-field" />
                  Chưa làm ({unansweredCount})
                </span>
              </div>

              <div className="my-4 h-px bg-line" />

              <dl className="space-y-1.5 text-[12px]">
                <div className="flex justify-between gap-2">
                  <dt className="text-muted">Chế độ</dt>
                  <dd className="font-medium text-ink">{info.modeLabel}</dd>
                </div>
                {course && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Khóa học</dt>
                    <dd className="truncate font-medium text-ink">{course.title}</dd>
                  </div>
                )}
                {!isAnswered && (
                  <div className="flex justify-between gap-2">
                    <dt className="text-muted">Đổi đáp án (câu này)</dt>
                    <dd className="font-medium text-ink">{draft.answerChanges} lần</dd>
                  </div>
                )}
              </dl>

              <div className="mt-5 space-y-2">
                <button
                  type="button"
                  disabled={finishSession.isPending}
                  onClick={() => {
                    setActionError(null);
                    if (unansweredCount > 0) {
                      setFinishDialog("submit_partial");
                    } else {
                      void executeFinish("submitted");
                    }
                  }}
                  className="h-[42px] w-full rounded-full bg-ink text-[13px] font-medium text-white hover:bg-black disabled:opacity-50"
                >
                  {finishSession.isPending && finishDialog === null ? "Đang nộp bài..." : "Nộp bài"}
                </button>
                <button
                  type="button"
                  disabled={finishSession.isPending}
                  onClick={() => {
                    setActionError(null);
                    setFinishDialog("abandon");
                  }}
                  className="h-[36px] w-full rounded-full text-[12px] text-muted hover:bg-[#FCF1EB] hover:text-warn disabled:opacity-50"
                >
                  Dừng giữa chừng
                </button>
              </div>
            </section>
          )}
        </aside>
      </div>

      <FinishConfirmDialog
        mode={finishDialog}
        unansweredCount={unansweredCount}
        pending={finishSession.isPending}
        error={finishDialog ? actionError : null}
        onConfirm={() => {
          void executeFinish(finishDialog === "abandon" ? "abandoned" : "submitted");
        }}
        onClose={() => {
          setFinishDialog(null);
          setActionError(null);
        }}
      />
    </div>
  );
}

function SessionWorkspace({
  session,
  course,
}: {
  session: SessionOut;
  course: CourseDetailOut | undefined;
}) {
  const [completedSummary, setCompletedSummary] = useState<SessionSummaryOut | null>(null);
  if (session.finished_at !== null || completedSummary !== null) {
    return <SessionSummaryReview session={session} summary={completedSummary} course={course} />;
  }
  return (
    <ActiveSessionWorkspace
      session={session}
      course={course}
      onCompleted={setCompletedSummary}
    />
  );
}

/** Trang phiên làm bài: tải phiên theo URL, tự chuyển giữa làm bài và tổng kết. */
export function PracticeSessionPage() {
  const { sessionId } = useParams();
  const id = Number(sessionId);
  const validId = Number.isInteger(id) && id > 0;

  const sessionQuery = usePracticeSession(validId ? id : Number.NaN);
  const courseQuery = useCourse(sessionQuery.data?.course_id);

  if (!validId) {
    return (
      <div className="mx-auto max-w-[760px] space-y-4">
        <Link
          to="/luyen-tap"
          className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
        >
          <IconChevronLeft size={16} /> Quay lại Luyện tập
        </Link>
        <section className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
          Mã phiên làm bài không hợp lệ.
        </section>
      </div>
    );
  }

  if (sessionQuery.isPending) {
    return (
      <div className="mx-auto max-w-[1120px] space-y-4">
        <div className="h-8 w-44 animate-pulse rounded-full bg-white" />
        <div className="h-96 animate-pulse rounded-[22px] bg-white" />
      </div>
    );
  }

  if (sessionQuery.error || !sessionQuery.data) {
    return (
      <div className="mx-auto max-w-[760px] space-y-4">
        <Link
          to="/luyen-tap"
          className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
        >
          <IconChevronLeft size={16} /> Quay lại Luyện tập
        </Link>
        <section className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
          {extractApiErrorMessage(sessionQuery.error, "Không tải được phiên làm bài.")}
        </section>
      </div>
    );
  }

  return (
    <SessionWorkspace
      key={sessionQuery.data.id}
      session={sessionQuery.data}
      course={courseQuery.data}
    />
  );
}
