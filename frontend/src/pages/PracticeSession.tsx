import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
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
import { isTestMode } from "../lib/course";
import { formatDurationMMSS } from "../lib/format";

const MAX_TIME_SPENT_MS = 3_600_000;

const SESSION_MODE_TITLES: Record<PracticeMode, string> = {
  adaptive: "Luyện thông minh",
  practice: "Luyện tập theo kỹ năng",
  mock: "Thi thử Part 5–6",
  unit_test: "Kiểm tra chương",
  placement: "Kiểm tra đầu vào",
};

function MockTimer({ seconds }: { seconds: number }) {
  const urgent = seconds <= 60;
  return (
    <div
      role="timer"
      aria-label={`Còn lại ${formatDurationMMSS(seconds)}`}
      className={`flex items-baseline gap-2 rounded-xl border px-4 py-2 ${
        urgent
          ? "border-rose-300 bg-rose-50 text-rose-700"
          : "border-line bg-paper-2 text-ink"
      }`}
    >
      <span className="mono-label !text-[10px]">Còn lại</span>
      <span className="font-mono text-2xl font-medium tabular-nums">
        {formatDurationMMSS(seconds)}
      </span>
    </div>
  );
}

function clampedElapsedMs(startedAt: number | null): number {
  if (startedAt === null) {
    return 0;
  }
  const elapsed = Math.round(performance.now() - startedAt);
  return Math.max(0, Math.min(MAX_TIME_SPENT_MS, elapsed));
}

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
      <div className="space-y-4 py-4 text-center">
        <p className="text-4xl font-bold text-indigo-600">404</p>
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-900">
            Không tìm thấy phiên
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

export function PracticeSessionView({ sessionId }: { sessionId: number }) {
  const queryClient = useQueryClient();

  const [selectedOptionId, setSelectedOptionId] = useState<number | null>(null);
  const [activeQuestionId, setActiveQuestionId] = useState<
    number | null
  >(null);
  const [pendingSubmitAction, setPendingSubmitAction] = useState<
    "submit" | "skip" | null
  >(null);
  const [confirmFinishEarly, setConfirmFinishEarly] = useState(false);

  const actionInFlightRef = useRef(false);
  const questionStartTimeRef = useRef<number | null>(null);
  const autoFinishFiredRef = useRef(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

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
        const updated = queryClient.getQueryData<PracticeSessionDetailOut>(
          queryKeys.practiceSession(sessionId)
        );
        if (updated && isTestMode(updated.session.mode)) {
          // Thi thử: không hiện đáp án, sang câu kế; làm hết thì nộp bài luôn
          setSelectedOptionId(null);
          setActiveQuestionId(null);
          if (updated.answers.length >= updated.questions.length) {
            finishMutation.mutate();
          }
          return;
        }
        setActiveQuestionId(answerOut.question_id);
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
      setActiveQuestionId(null);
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
      for (const root of ["plan", "goal", "units", "analytics", "today"]) {
        void queryClient.invalidateQueries({ queryKey: [root] });
      }
    },
    onSettled: () => {
      actionInFlightRef.current = false;
    },
  });

  const data = sessionQuery.data;
  const isSessionFinished = Boolean(
    data && data.session.finished_at !== null
  );
  const isMock = isTestMode(data?.session.mode);
  const deadlineMs =
    isMock && data?.session.deadline_at
      ? Date.parse(data.session.deadline_at)
      : null;
  const secondsLeft =
    deadlineMs !== null ? Math.max(0, Math.ceil((deadlineMs - nowMs) / 1000)) : null;
  const timeUp = secondsLeft !== null && secondsLeft <= 0;

  const answersByQuestionId = new Map<number, SubmitAnswerOut>(
    (data?.answers ?? []).map((answer) => [answer.question_id, answer])
  );
  const questions = data?.questions ?? [];

  const viewingQuestion =
    activeQuestionId !== null
      ? questions.find((q) => q.id === activeQuestionId)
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

  // Đồng hồ thi thử: cập nhật mỗi giây khi bài còn mở
  useEffect(() => {
    if (deadlineMs === null || isSessionFinished) {
      return;
    }
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [deadlineMs, isSessionFinished]);

  // Hết giờ: tự nộp bài (một lần; nếu lỗi người học bấm nộp lại)
  const submitPending = submitMutation.isPending;
  const finishPending = finishMutation.isPending;
  const finishSucceeded = finishMutation.isSuccess;
  const mutateFinish = finishMutation.mutate;
  useEffect(() => {
    if (
      !timeUp ||
      isSessionFinished ||
      autoFinishFiredRef.current ||
      submitPending ||
      finishPending ||
      finishSucceeded
    ) {
      return;
    }
    autoFinishFiredRef.current = true;
    actionInFlightRef.current = true;
    mutateFinish();
  }, [timeUp, isSessionFinished, submitPending, finishPending, finishSucceeded, mutateFinish]);

  // Phím tắt: 1-4 hoặc A-D để chọn đáp án
  useEffect(() => {
    if (isSessionFinished || !currentQuestion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") {
        if ((target as HTMLInputElement).type !== "radio") return;
      }
      const submitted = isMock ? false : isCurrentQuestionSubmitted;
      const locked =
        submitted ||
        submitMutation.isPending ||
        finishMutation.isPending ||
        timeUp;
      if (locked) return;

      const key = e.key.toUpperCase();
      const idx =
        key === "1" || key === "A"
          ? 0
          : key === "2" || key === "B"
            ? 1
            : key === "3" || key === "C"
              ? 2
              : key === "4" || key === "D"
                ? 3
                : -1;
      if (idx >= 0 && idx < currentQuestion.options.length) {
        e.preventDefault();
        setSelectedOptionId(currentQuestion.options[idx].id);
        setConfirmFinishEarly(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [
    isSessionFinished,
    currentQuestion,
    isMock,
    isCurrentQuestionSubmitted,
    submitMutation.isPending,
    finishMutation.isPending,
    timeUp,
  ]);

  if (sessionQuery.isPending) {
    return (
      <Card title="Phiên luyện tập">
        <div className="flex items-center gap-3 py-6 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải phiên luyện tập...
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
  // Thi thử: không hiện đáp án khi bài còn mở
  const submittedFeedback = isMock
    ? null
    : (answersByQuestionId.get(currentQuestion.id) ?? null);
  const hasMoreUnanswered = questions.some(
    (q) => q.id !== currentQuestion.id && !answersByQuestionId.has(q.id)
  );
  const displayedSelectedOptionId = submittedFeedback
    ? submittedFeedback.selected_option_id
    : selectedOptionId;

  const isMutating = submitMutation.isPending || finishMutation.isPending;
  const isTransitioningToResult =
    finishMutation.isSuccess && sessionQuery.isFetching;
  const isActionLocked = isMutating || isTransitioningToResult || timeUp;
  const isRadioLocked = submittedFeedback !== null || isActionLocked;

  const getClampedTimeSpentMs = (): number =>
    clampedElapsedMs(questionStartTimeRef.current);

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
    setActiveQuestionId(null);
    setSelectedOptionId(null);
    setConfirmFinishEarly(false);
    submitMutation.reset();
    finishMutation.reset();
  };

  const hasMutationErrors =
    submitMutation.isError || finishMutation.isError;

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
        <div>
          <span className="kicker">{sessionTitle}</span>
          <h1 className="mt-3 font-serif text-[1.9rem] leading-none font-medium tracking-tight">
            Câu {displayIndex + 1}
            <span className="text-ink-3">/{total}</span>
          </h1>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {data.session.predicted_correct != null ? (
            <span className="rounded-lg border border-line bg-paper-2 px-3 py-1.5 font-mono text-[11px] text-ink-2">
              Dự đoán BKT:{" "}
              <b className="text-ink">
                {data.session.predicted_correct.toLocaleString("vi-VN", {
                  maximumFractionDigits: 1,
                })}
              </b>
              /{total} câu
            </span>
          ) : null}
          {secondsLeft !== null ? <MockTimer seconds={secondsLeft} /> : null}
        </div>
      </header>

      {/* Thanh phiếu câu hỏi trực tiếp */}
      <nav
        aria-label="Danh sách câu hỏi trong phiên"
        className="panel flex flex-wrap items-center justify-between gap-3 px-4 py-3"
      >
        <div className="flex flex-wrap items-center gap-1.5">
          {questions.map((q, idx) => {
            const ans = answersByQuestionId.get(q.id);
            const isCurrent = q.id === currentQuestion.id;
            const lockedInMock = isMock && ans !== undefined && !isCurrent;
            let pillStyle =
              "border-line bg-paper text-ink-2 hover:border-accent hover:text-accent-deep";
            if (ans) {
              if (isMock) {
                pillStyle = "border-accent/40 bg-accent-soft text-accent-deep";
              } else if (ans.selected_option_id === null) {
                pillStyle = "border-gold/40 bg-gold-soft text-gold";
              } else if (ans.is_correct) {
                pillStyle = "border-sage/40 bg-sage-soft text-sage";
              } else {
                pillStyle = "border-rose-300 bg-rose-50 text-rose-700";
              }
            }
            if (isCurrent) {
              pillStyle += " ring-2 ring-accent ring-offset-1 font-semibold";
            }
            return (
              <button
                key={q.id}
                type="button"
                disabled={lockedInMock || isActionLocked}
                onClick={() => {
                  setActiveQuestionId(q.id);
                  setSelectedOptionId(null);
                  setConfirmFinishEarly(false);
                }}
                aria-label={`Câu ${idx + 1}${ans ? " (đã nộp)" : ""}`}
                aria-current={isCurrent ? "step" : undefined}
                className={`grid h-8 w-8 place-items-center rounded-lg border font-mono text-[11.5px] transition ${pillStyle} ${
                  lockedInMock ? "cursor-not-allowed opacity-75" : "cursor-pointer"
                }`}
              >
                {idx + 1}
              </button>
            );
          })}
        </div>
        <span className="hidden font-mono text-[10.5px] text-ink-3 md:inline">
          Phím tắt: <kbd className="kbd-hint">1</kbd>–<kbd className="kbd-hint">4</kbd> chọn ·{" "}
          <kbd className="kbd-hint">Enter</kbd> nộp / tiếp
        </span>
      </nav>

      {timeUp ? (
        <Alert variant="info" title="Hết giờ">
          {finishMutation.isError ? (
            <div className="space-y-3">
              <p>
                {extractApiErrorMessage(
                  finishMutation.error,
                  "Chưa nộp được bài. Vui lòng thử lại."
                )}
              </p>
              <Button size="sm" onClick={handleFinishSession}>
                Nộp bài
              </Button>
            </div>
          ) : (
            "Đang nộp bài và chấm điểm…"
          )}
        </Alert>
      ) : null}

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
        showSubmissionBanner={!isMock}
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
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {hasMoreUnanswered ? (
                  <>
                    <Button
                      variant="primary"
                      disabled={isActionLocked}
                      onClick={handleNextQuestion}
                    >
                      Câu tiếp
                    </Button>
                    <Button
                      variant="outline"
                      disabled={isActionLocked || confirmFinishEarly}
                      onClick={handleRequestFinishEarly}
                    >
                      Kết thúc sớm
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
                    Xem kết quả
                  </Button>
                )}
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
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
                    {isMock ? "Trả lời" : "Nộp"}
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
                    Bỏ qua
                  </Button>
                </div>
                <Button
                  variant="outline"
                  disabled={isActionLocked || confirmFinishEarly}
                  onClick={handleRequestFinishEarly}
                >
                  {isMock ? "Nộp bài" : "Kết thúc sớm"}
                </Button>
              </div>
            )}

            {confirmFinishEarly &&
            (!submittedFeedback || hasMoreUnanswered) ? (
              <Alert
                variant="info"
                title={isMock ? "Xác nhận nộp bài" : "Xác nhận kết thúc sớm"}
              >
                <div className="space-y-3">
                  <p>
                    {isMock
                      ? `Nộp bài khi còn ${total - data.answers.length} câu chưa làm? Các câu này tính là sai.`
                      : "Kết thúc phiên? Các câu chưa làm sẽ tính là sai"}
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
                      Xác nhận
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
