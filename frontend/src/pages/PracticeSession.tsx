import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Flag,
  Keyboard,
  MinusCircle,
  Send,
  SkipForward,
  Sparkles,
  Target,
  XCircle,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { finishSession, getSession, submitAnswer } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
  PracticeMode,
  PracticeSessionDetailOut,
  PracticeSessionFinishOut,
  SubmitAnswerIn,
  SubmitAnswerOut,
} from "../api/types";
import { QuestionCard } from "../components/practice/QuestionCard";
import { ResultView } from "../components/practice/ResultView";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";

const MAX_TIME_SPENT_MS = 3_600_000;

const SESSION_MODE_TITLES: Record<PracticeMode, string> = {
  adaptive: "Luyện thông minh AI",
  practice: "Luyện tập theo kỹ năng",
};

function parsePositiveSessionId(idParam: string | undefined): number | null {
  if (!idParam || !/^\d+$/.test(idParam)) {
    return null;
  }
  const parsed = Number(idParam);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function SessionNotFoundView() {
  return (
    <Card>
      <div className="space-y-4 py-8 text-center">
        <p className="font-mono text-5xl font-extrabold text-indigo-600">404</p>
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">
            Không tìm thấy phiên luyện tập
          </h2>
          <p className="text-sm text-slate-500">
            Phiên luyện tập này không tồn tại hoặc bạn không có quyền truy cập.
          </p>
        </div>
        <div className="pt-2">
          <LinkButton to="/practice">Quay lại luyện tập</LinkButton>
        </div>
      </div>
    </Card>
  );
}

function PracticeSessionView({ sessionId }: { sessionId: number }) {
  const queryClient = useQueryClient();

  const [selectedOptionId, setSelectedOptionId] = useState<number | null>(null);
  const [viewingSubmittedQuestionId, setViewingSubmittedQuestionId] = useState<
    number | null
  >(null);
  const [pendingSubmitAction, setPendingSubmitAction] = useState<
    "submit" | "skip" | null
  >(null);
  const [confirmFinishEarly, setConfirmFinishEarly] = useState(false);

  const actionInFlightRef = useRef(false);
  const questionStartTimeRef = useRef<number | null>(null);

  const sessionQuery = useQuery({
    queryKey: queryKeys.practiceSession(sessionId),
    queryFn: () => getSession(sessionId),
  });

  const submitMutation = useMutation<SubmitAnswerOut, unknown, SubmitAnswerIn>(
    {
      mutationFn: (payload) => submitAnswer(sessionId, payload),
      onSuccess: (answerOut) => {
        queryClient.setQueryData<PracticeSessionDetailOut>(
          queryKeys.practiceSession(sessionId),
          (oldData) => {
            if (!oldData) {
              return oldData;
            }
            const alreadyRecorded = oldData.answers.some(
              (item) => item.question_id === answerOut.question_id
            );
            if (alreadyRecorded) {
              return oldData;
            }
            return {
              ...oldData,
              answers: [...oldData.answers, answerOut],
            };
          }
        );
        setViewingSubmittedQuestionId(answerOut.question_id);
      },
      onError: (err) => {
        if (axios.isAxiosError(err) && err.response?.status === 409) {
          void queryClient.invalidateQueries({
            queryKey: queryKeys.practiceSession(sessionId),
          });
        }
      },
      onSettled: () => {
        setPendingSubmitAction(null);
        actionInFlightRef.current = false;
      },
    }
  );

  const finishMutation = useMutation<PracticeSessionFinishOut, unknown, void>({
    mutationFn: () => finishSession(sessionId),
    onSuccess: (finishOut) => {
      setViewingSubmittedQuestionId(null);
      setSelectedOptionId(null);
      setConfirmFinishEarly(false);
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSession(sessionId),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.mastery(finishOut.subject_id),
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.analyticsRoot,
      });
    },
    onSettled: () => {
      actionInFlightRef.current = false;
    },
  });

  const data = sessionQuery.data;
  const isSessionFinished = Boolean(
    data && data.session.finished_at !== null
  );

  const answersByQuestionId = new Map<number, SubmitAnswerOut>(
    (data?.answers ?? []).map((answer) => [answer.question_id, answer])
  );
  const questions = data?.questions ?? [];

  const viewingQuestion =
    viewingSubmittedQuestionId !== null
      ? questions.find((q) => q.id === viewingSubmittedQuestionId)
      : undefined;
  const firstUnansweredQuestion = questions.find(
    (q) => !answersByQuestionId.has(q.id)
  );
  const currentQuestion =
    !isSessionFinished && questions.length > 0
      ? (viewingQuestion ??
        firstUnansweredQuestion ??
        questions[questions.length - 1])
      : null;

  const currentQuestionId = currentQuestion?.id ?? null;
  const isCurrentQuestionSubmitted =
    currentQuestionId !== null && answersByQuestionId.has(currentQuestionId);

  useEffect(() => {
    if (currentQuestionId !== null && !isCurrentQuestionSubmitted) {
      questionStartTimeRef.current = performance.now();
    }
  }, [currentQuestionId, isCurrentQuestionSubmitted]);

  const isMutating = submitMutation.isPending || finishMutation.isPending;
  const isTransitioningToResult =
    finishMutation.isSuccess && sessionQuery.isFetching;
  const isActionLocked = isMutating || isTransitioningToResult;

  // Keyboard shortcuts: 1-4 or A-D to select option
  useEffect(() => {
    if (
      !currentQuestion ||
      isSessionFinished ||
      isCurrentQuestionSubmitted ||
      isActionLocked
    ) {
      return undefined;
    }

    const handleKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.metaKey || event.ctrlKey || event.altKey) {
        return;
      }

      const key = event.key.toUpperCase();
      const indexMap: Record<string, number> = {
        "1": 0,
        "2": 1,
        "3": 2,
        "4": 3,
        A: 0,
        B: 1,
        C: 2,
        D: 3,
      };
      const idx = indexMap[key];
      if (idx !== undefined && idx < currentQuestion.options.length) {
        event.preventDefault();
        setSelectedOptionId(currentQuestion.options[idx].id);
        setConfirmFinishEarly(false);
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [
    currentQuestion,
    isActionLocked,
    isCurrentQuestionSubmitted,
    isSessionFinished,
  ]);

  if (sessionQuery.isPending) {
    return (
      <Card title="Phiên luyện tập">
        <div className="flex items-center gap-3 py-8 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải dữ liệu phiên luyện tập...
          </span>
        </div>
      </Card>
    );
  }

  if (sessionQuery.isError && !data) {
    if (
      axios.isAxiosError(sessionQuery.error) &&
      sessionQuery.error.response?.status === 404
    ) {
      return <SessionNotFoundView />;
    }

    return (
      <Card title="Phiên luyện tập">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải phiên luyện tập">
            {extractApiErrorMessage(
              sessionQuery.error,
              "Đã xảy ra lỗi khi tải phiên luyện tập. Vui lòng thử lại."
            )}
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={() => void sessionQuery.refetch()}
              isLoading={sessionQuery.isFetching}
              loadingText="Đang thử lại..."
            >
              Thử lại
            </Button>
            <LinkButton to="/practice" variant="outline">
              Quay lại luyện tập
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }

  if (!data) {
    return <SessionNotFoundView />;
  }

  const sessionTitle = SESSION_MODE_TITLES[data.session.mode];

  if (data.session.finished_at !== null) {
    if (data.result === null) {
      return (
        <Card title={sessionTitle}>
          <div className="space-y-4">
            <Alert variant="error" title="Thiếu dữ liệu kết quả">
              Phiên đã kết thúc nhưng chưa nhận được dữ liệu tổng kết.
            </Alert>
            <div className="flex flex-wrap gap-3">
              <Button
                onClick={() => void sessionQuery.refetch()}
                isLoading={sessionQuery.isFetching}
                loadingText="Đang tải lại..."
              >
                Tải lại
              </Button>
              <LinkButton to="/practice" variant="outline">
                Quay lại luyện tập
              </LinkButton>
            </div>
          </div>
        </Card>
      );
    }

    return (
      <ResultView
        data={data}
        result={data.result}
        isRefreshing={sessionQuery.isFetching}
        refreshError={sessionQuery.isError ? sessionQuery.error : null}
        onRetryRefresh={() => void sessionQuery.refetch()}
      />
    );
  }

  if (!currentQuestion) {
    return (
      <Card title={sessionTitle}>
        <div className="space-y-4">
          <Alert variant="info">
            Phiên luyện tập này chưa có câu hỏi nào.
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={() => {
                if (
                  actionInFlightRef.current ||
                  submitMutation.isPending ||
                  finishMutation.isPending
                ) {
                  return;
                }
                actionInFlightRef.current = true;
                finishMutation.mutate();
              }}
              isLoading={finishMutation.isPending}
              loadingText="Đang kết thúc..."
            >
              Kết thúc phiên
            </Button>
            <LinkButton to="/practice" variant="outline">
              Quay lại luyện tập
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }

  const total = questions.length;
  const displayIndex = questions.findIndex((q) => q.id === currentQuestion.id);
  const submittedFeedback =
    answersByQuestionId.get(currentQuestion.id) ?? null;
  const hasMoreUnanswered = questions.some(
    (q) => q.id !== currentQuestion.id && !answersByQuestionId.has(q.id)
  );
  const displayedSelectedOptionId = submittedFeedback
    ? submittedFeedback.selected_option_id
    : selectedOptionId;

  const isRadioLocked = submittedFeedback !== null || isActionLocked;

  const answeredCorrectCount = data.answers.filter(
    (a) => a.selected_option_id !== null && a.is_correct
  ).length;
  const answeredWrongCount = data.answers.filter(
    (a) => a.selected_option_id !== null && !a.is_correct
  ).length;
  const skippedCount = data.answers.filter(
    (a) => a.selected_option_id === null
  ).length;

  const getClampedTimeSpentMs = (): number => {
    const startedAt = questionStartTimeRef.current;
    if (startedAt === null) {
      return 0;
    }
    const elapsed = Math.round(performance.now() - startedAt);
    return Math.max(0, Math.min(MAX_TIME_SPENT_MS, elapsed));
  };

  const handleSubmitSelectedOption = () => {
    if (selectedOptionId === null || isActionLocked) {
      return;
    }
    if (actionInFlightRef.current) {
      return;
    }
    actionInFlightRef.current = true;
    setConfirmFinishEarly(false);
    setPendingSubmitAction("submit");
    if (finishMutation.isError) {
      finishMutation.reset();
    }
    submitMutation.mutate({
      question_id: currentQuestion.id,
      option_id: selectedOptionId,
      time_spent_ms: getClampedTimeSpentMs(),
    });
  };

  const handleSkipQuestion = () => {
    if (isActionLocked) {
      return;
    }
    if (actionInFlightRef.current) {
      return;
    }
    actionInFlightRef.current = true;
    setConfirmFinishEarly(false);
    setPendingSubmitAction("skip");
    if (finishMutation.isError) {
      finishMutation.reset();
    }
    submitMutation.mutate({
      question_id: currentQuestion.id,
      option_id: null,
      time_spent_ms: getClampedTimeSpentMs(),
    });
  };

  const handleRequestFinishEarly = () => {
    if (isActionLocked) {
      return;
    }
    setConfirmFinishEarly(true);
  };

  const handleFinishSession = () => {
    if (isActionLocked) {
      return;
    }
    if (actionInFlightRef.current) {
      return;
    }
    actionInFlightRef.current = true;
    if (submitMutation.isError) {
      submitMutation.reset();
    }
    finishMutation.mutate();
  };

  const handleNextQuestion = () => {
    setViewingSubmittedQuestionId(null);
    setSelectedOptionId(null);
    setConfirmFinishEarly(false);
    submitMutation.reset();
    finishMutation.reset();
  };

  const hasMutationErrors =
    submitMutation.isError || finishMutation.isError;

  return (
    <div className="space-y-5">
      {/* Exam Studio Top Header */}
      <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white px-5 py-4 shadow-2xs sm:flex-row sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-3">
          <LinkButton to="/practice" variant="outline" size="sm">
            <ArrowLeft className="h-4 w-4" aria-hidden="true" />
            <span>Thoát</span>
          </LinkButton>

          <div className="flex items-center gap-2">
            <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
              {data.session.mode === "adaptive" ? (
                <Sparkles className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Target className="h-4 w-4" aria-hidden="true" />
              )}
            </span>
            <div>
              <h1 className="text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
                {sessionTitle}
              </h1>
            </div>
          </div>
        </div>

        {/* Live Session Scoreboard & Shortcuts */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-2 rounded-xl border border-slate-200/80 bg-slate-50 px-3 py-1.5 text-xs font-bold tabular-nums">
            <span
              className="inline-flex items-center gap-1 text-emerald-700"
              title="Số câu đúng"
            >
              <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
              {answeredCorrectCount}
            </span>
            <span className="text-slate-300">|</span>
            <span
              className="inline-flex items-center gap-1 text-rose-700"
              title="Số câu sai"
            >
              <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {answeredWrongCount}
            </span>
            <span className="text-slate-300">|</span>
            <span
              className="inline-flex items-center gap-1 text-amber-700"
              title="Số câu bỏ qua"
            >
              <MinusCircle className="h-3.5 w-3.5" aria-hidden="true" />
              {skippedCount}
            </span>
          </div>

          <span className="hidden items-center gap-1.5 rounded-xl border border-slate-200/70 bg-white px-2.5 py-1.5 text-[11px] font-medium text-slate-500 xl:inline-flex">
            <Keyboard className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
            <span>Phím A–D để chọn</span>
          </span>
        </div>
      </div>

      {/* Question Navigator Palette (1..N) */}
      <div className="rounded-2xl border border-slate-200/80 bg-white px-4 py-3 shadow-2xs sm:px-5">
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5">
          <span className="text-xs font-bold uppercase tracking-wider text-slate-400">
            Bảng điều hướng câu hỏi ({data.answers.length}/{total} đã nộp)
          </span>
          {viewingSubmittedQuestionId !== null && firstUnansweredQuestion ? (
            <button
              type="button"
              onClick={handleNextQuestion}
              className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 hover:text-indigo-700 cursor-pointer"
            >
              <span>Quay lại câu đang làm</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          ) : null}
        </div>

        <div
          role="navigation"
          aria-label="Danh sách câu hỏi trong phiên"
          className="flex flex-wrap gap-1.5"
        >
          {questions.map((q, idx) => {
            const ans = answersByQuestionId.get(q.id);
            const isCurrent = q.id === currentQuestion.id;
            const isFirstUnanswered = firstUnansweredQuestion?.id === q.id;
            const canClick = Boolean(ans) || isFirstUnanswered;

            let pillStyle =
              "border-slate-200 bg-slate-50 text-slate-400 cursor-default";
            if (isCurrent) {
              pillStyle =
                "border-indigo-600 bg-indigo-600 text-white shadow-xs ring-2 ring-indigo-600/20 cursor-pointer";
            } else if (ans) {
              if (ans.selected_option_id === null) {
                pillStyle =
                  "border-amber-300 bg-amber-50 text-amber-800 hover:bg-amber-100 cursor-pointer";
              } else if (ans.is_correct) {
                pillStyle =
                  "border-emerald-300 bg-emerald-50 text-emerald-700 hover:bg-emerald-100 cursor-pointer";
              } else {
                pillStyle =
                  "border-rose-300 bg-rose-50 text-rose-700 hover:bg-rose-100 cursor-pointer";
              }
            } else if (isFirstUnanswered) {
              pillStyle =
                "border-indigo-300 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 cursor-pointer";
            }

            return (
              <button
                key={q.id}
                type="button"
                disabled={!canClick || isActionLocked}
                onClick={() => {
                  if (isFirstUnanswered) {
                    handleNextQuestion();
                  } else if (ans) {
                    setViewingSubmittedQuestionId(q.id);
                    setConfirmFinishEarly(false);
                  }
                }}
                aria-label={`Câu ${idx + 1}`}
                aria-current={isCurrent ? "step" : undefined}
                className={`flex h-8 w-8 items-center justify-center rounded-lg border font-mono text-xs font-extrabold transition-all tabular-nums ${pillStyle}`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
      </div>

      {sessionQuery.isError ? (
        <Alert
          variant="error"
          title="Không thể làm mới dữ liệu phiên"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void sessionQuery.refetch()}
              isLoading={sessionQuery.isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            sessionQuery.error,
            "Không thể đồng bộ trạng thái mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      <QuestionCard
        interactive
        question={currentQuestion}
        questionNumber={displayIndex + 1}
        totalQuestions={total}
        submittedCount={data.answers.length}
        showProgress
        selectedOptionId={displayedSelectedOptionId}
        disabled={isRadioLocked}
        onSelectOption={(optionId) => {
          setSelectedOptionId(optionId);
          setConfirmFinishEarly(false);
          if (submitMutation.isError) {
            submitMutation.reset();
          }
        }}
        answer={submittedFeedback}
        feedback={submittedFeedback}
        showSubmissionBanner
        beforeFeedback={
          hasMutationErrors ? (
            <>
              {submitMutation.isError ? (
                <Alert variant="error">
                  {extractApiErrorMessage(
                    submitMutation.error,
                    "Không thể nộp câu trả lời. Vui lòng thử lại."
                  )}
                </Alert>
              ) : null}
              {finishMutation.isError ? (
                <Alert variant="error">
                  {extractApiErrorMessage(
                    finishMutation.error,
                    "Không thể kết thúc phiên luyện tập. Vui lòng thử lại."
                  )}
                </Alert>
              ) : null}
            </>
          ) : undefined
        }
        footer={
          <>
            {submittedFeedback ? (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                {hasMoreUnanswered ? (
                  <>
                    <Button
                      variant="primary"
                      disabled={isActionLocked}
                      onClick={handleNextQuestion}
                    >
                      <span>Câu tiếp theo</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="outline"
                      disabled={isActionLocked || confirmFinishEarly}
                      onClick={handleRequestFinishEarly}
                    >
                      <Flag className="h-4 w-4 text-slate-500" aria-hidden="true" />
                      <span>Kết thúc sớm</span>
                    </Button>
                  </>
                ) : (
                  <Button
                    variant="primary"
                    disabled={isActionLocked}
                    isLoading={
                      finishMutation.isPending || isTransitioningToResult
                    }
                    loadingText="Đang tổng kết..."
                    onClick={handleFinishSession}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>Hoàn thành & Xem kết quả</span>
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="primary"
                    disabled={selectedOptionId === null || isActionLocked}
                    isLoading={
                      submitMutation.isPending &&
                      pendingSubmitAction === "submit"
                    }
                    loadingText="Đang nộp..."
                    onClick={handleSubmitSelectedOption}
                  >
                    <Send className="h-4 w-4" aria-hidden="true" />
                    <span>Nộp đáp án</span>
                  </Button>
                  <Button
                    variant="secondary"
                    disabled={isActionLocked}
                    isLoading={
                      submitMutation.isPending && pendingSubmitAction === "skip"
                    }
                    loadingText="Đang bỏ qua..."
                    onClick={handleSkipQuestion}
                  >
                    <SkipForward className="h-4 w-4" aria-hidden="true" />
                    <span>Bỏ qua câu này</span>
                  </Button>
                </div>
                <Button
                  variant="outline"
                  disabled={isActionLocked || confirmFinishEarly}
                  onClick={handleRequestFinishEarly}
                >
                  <Flag className="h-4 w-4 text-slate-500" aria-hidden="true" />
                  <span>Kết thúc sớm</span>
                </Button>
              </div>
            )}

            {confirmFinishEarly &&
            (!submittedFeedback || hasMoreUnanswered) ? (
              <Alert variant="info" title="Xác nhận kết thúc sớm">
                <div className="space-y-3">
                  <p>
                    Bạn có chắc muốn kết thúc phiên ngay bây giờ? Các câu chưa
                    làm sẽ được tính là chưa trả lời (0 điểm).
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="danger"
                      disabled={isActionLocked}
                      isLoading={
                        finishMutation.isPending || isTransitioningToResult
                      }
                      loadingText="Đang kết thúc..."
                      onClick={handleFinishSession}
                    >
                      Xác nhận kết thúc
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={isActionLocked}
                      onClick={() => setConfirmFinishEarly(false)}
                    >
                      Hủy
                    </Button>
                  </div>
                </div>
              </Alert>
            ) : null}
          </>
        }
      />
    </div>
  );
}

export function PracticeSession() {
  const { id } = useParams<{ id: string }>();
  const sessionId = parsePositiveSessionId(id);

  if (sessionId === null) {
    return <SessionNotFoundView />;
  }

  return <PracticeSessionView key={sessionId} sessionId={sessionId} />;
}
