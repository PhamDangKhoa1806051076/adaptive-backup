import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useEffect, useRef, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { finishSession, getSession, submitAnswer } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
  OptionFeedbackOut,
  PracticeQuestionOut,
  PracticeSessionDetailOut,
  PracticeSessionFinishOut,
  QuestionFeedbackOut,
  SubmitAnswerIn,
  SubmitAnswerOut,
} from "../api/types";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";
import { formatDateTimeHCM, toPercentage } from "../lib/format";

const MAX_TIME_SPENT_MS = 3_600_000;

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

function getSkillDisplayName(question: PracticeQuestionOut): string {
  return question.skill_name ?? question.skill_code ?? "Kỹ năng";
}

function formatMasteryChange(
  skillName: string,
  masteryBefore: number | null,
  masteryAfter: number | null
): string | null {
  if (masteryBefore === null || masteryAfter === null) {
    return null;
  }
  return `Năng lực ${skillName}: ${toPercentage(masteryBefore)}% → ${toPercentage(masteryAfter)}%`;
}

function getOptionContainerClasses({
  hasFeedback,
  isCorrect,
  isSelected,
}: {
  hasFeedback: boolean;
  isCorrect: boolean;
  isSelected: boolean;
}): string {
  if (hasFeedback) {
    if (isCorrect) {
      return "border-emerald-500 bg-emerald-50 text-emerald-950";
    }
    if (isSelected) {
      return "border-rose-500 bg-rose-50 text-rose-950";
    }
    return "border-slate-200 bg-slate-50/70 text-slate-700";
  }

  if (isSelected) {
    return "border-indigo-500 bg-indigo-50/70 text-slate-900";
  }

  return "border-slate-200 bg-white text-slate-800 hover:bg-slate-50";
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
          <Link
            to="/practice"
            className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
          >
            Quay lại luyện tập
          </Link>
        </div>
      </div>
    </Card>
  );
}

function PassageBlock({ content }: { content: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
      <p className="mb-1.5 text-xs font-semibold uppercase tracking-wider text-slate-500">
        Đoạn văn
      </p>
      <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">
        {content}
      </p>
    </div>
  );
}

function OptionStatusBadges({
  isSelected,
  isCorrect,
}: {
  isSelected: boolean;
  isCorrect: boolean;
}) {
  if (!isSelected && !isCorrect) {
    return null;
  }

  return (
    <div className="flex flex-wrap gap-1.5">
      {isSelected ? (
        <span
          className={`rounded-full px-2 py-0.5 text-xs font-medium ${
            isCorrect
              ? "bg-emerald-100 text-emerald-800"
              : "bg-rose-100 text-rose-800"
          }`}
        >
          Bạn chọn
        </span>
      ) : null}
      {isCorrect ? (
        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-xs font-medium text-emerald-800">
          Đáp án đúng
        </span>
      ) : null}
    </div>
  );
}

function FeedbackDetailsBlock({
  explanation,
  masteryLine,
}: {
  explanation: string;
  masteryLine: string | null;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
      {masteryLine ? (
        <p className="text-sm font-semibold text-indigo-700">{masteryLine}</p>
      ) : null}
      <div className="space-y-1">
        <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
          Giải thích
        </p>
        <p className="whitespace-pre-line text-sm leading-relaxed text-slate-800">
          {explanation}
        </p>
      </div>
    </div>
  );
}

function SubmissionStatusBanner({
  feedback,
}: {
  feedback: SubmitAnswerOut;
}) {
  if (feedback.selected_option_id === null) {
    return (
      <Alert variant="info">
        {`Bạn đã bỏ qua câu hỏi này. Đáp án đúng là ${feedback.correct_option_label}.`}
      </Alert>
    );
  }
  if (feedback.is_correct) {
    return <Alert variant="success">Chính xác!</Alert>;
  }
  return (
    <Alert variant="error">
      {`Chưa chính xác. Đáp án đúng là ${feedback.correct_option_label}.`}
    </Alert>
  );
}

function SessionResultView({
  data,
  result,
  isRefreshing,
  refreshError,
  onRetryRefresh,
}: {
  data: PracticeSessionDetailOut;
  result: PracticeSessionFinishOut;
  isRefreshing: boolean;
  refreshError: unknown;
  onRetryRefresh: () => void;
}) {
  const answerByQuestionId = new Map<number, SubmitAnswerOut>(
    data.answers.map((answer) => [answer.question_id, answer])
  );
  const unansweredFeedbackByQuestionId = new Map<number, QuestionFeedbackOut>(
    data.unanswered_feedbacks.map((fb) => [fb.question_id, fb])
  );
  const accuracyPercent = toPercentage(result.accuracy);

  return (
    <div className="space-y-6">
      {refreshError ? (
        <Alert
          variant="error"
          title="Không thể làm mới kết quả"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={onRetryRefresh}
              isLoading={isRefreshing}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            refreshError,
            "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      <Card
        title="Kết quả phiên luyện tập"
        description={`Bắt đầu: ${formatDateTimeHCM(result.started_at)} • Kết thúc: ${formatDateTimeHCM(result.finished_at)}`}
      >
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3">
              <p className="text-xs font-medium text-indigo-700">Điểm số</p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-indigo-950">
                {result.score}
              </p>
            </div>
            <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
              <p className="text-xs font-medium text-emerald-700">
                Độ chính xác
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-emerald-950">
                {`${accuracyPercent}%`}
              </p>
            </div>
            <div className="col-span-2 rounded-xl border border-slate-200 bg-slate-50 px-4 py-3 sm:col-span-1">
              <p className="text-xs font-medium text-slate-600">
                Câu đúng / Tổng
              </p>
              <p className="mt-1 text-2xl font-bold tabular-nums text-slate-900">
                {`${result.correct}/${result.total}`}
              </p>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Đúng</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700">
                {result.correct}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Bỏ qua</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-amber-700">
                {result.skipped}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Chưa làm</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-700">
                {result.unanswered}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Tổng số câu</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
                {result.total}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <Link
              to="/practice"
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-4 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Luyện tiếp
            </Link>
            <Link
              to="/mastery"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              Xem năng lực
            </Link>
          </div>
        </div>
      </Card>

      <Card title="Kết quả theo kỹ năng">
        {result.by_skill.length === 0 ? (
          <Alert variant="info">Chưa có dữ liệu thống kê theo kỹ năng.</Alert>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-semibold uppercase tracking-wider text-slate-500">
                  <th scope="col" className="py-2.5 pr-4">
                    Kỹ năng
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-2.5 text-right"
                  >
                    Đúng
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-2.5 text-right"
                  >
                    Bỏ qua
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-2.5 text-right"
                  >
                    Chưa làm
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-2.5 text-right"
                  >
                    Điểm
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap pl-3 py-2.5 text-right"
                  >
                    Chính xác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.by_skill.map((skillRow) => (
                  <tr key={skillRow.skill_id}>
                    <td className="py-3 pr-4 font-medium text-slate-900">
                      {skillRow.skill_name}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                      {`${skillRow.correct}/${skillRow.total}`}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                      {skillRow.skipped}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right tabular-nums text-slate-700">
                      {skillRow.unanswered}
                    </td>
                    <td className="whitespace-nowrap px-3 py-3 text-right font-semibold tabular-nums text-slate-900">
                      {skillRow.score}
                    </td>
                    <td className="whitespace-nowrap pl-3 py-3 text-right tabular-nums text-slate-700">
                      {`${toPercentage(skillRow.accuracy)}%`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">
          Chi tiết từng câu hỏi
        </h2>
        {data.questions.map((question, index) => {
          const answer = answerByQuestionId.get(question.id) ?? null;
          const unansweredFeedback =
            unansweredFeedbackByQuestionId.get(question.id) ?? null;
          const feedback: QuestionFeedbackOut | null =
            answer ?? unansweredFeedback;
          const skillName = getSkillDisplayName(question);
          const masteryLine = answer
            ? formatMasteryChange(
                skillName,
                answer.mastery_before,
                answer.mastery_after
              )
            : null;

          let statusLabel = "Chưa làm";
          let statusBadgeClass = "bg-slate-100 text-slate-700";
          if (answer) {
            if (answer.selected_option_id === null) {
              statusLabel = "Bỏ qua";
              statusBadgeClass = "bg-amber-50 text-amber-800";
            } else if (answer.is_correct) {
              statusLabel = "Đúng";
              statusBadgeClass = "bg-emerald-50 text-emerald-700";
            } else {
              statusLabel = "Sai";
              statusBadgeClass = "bg-rose-50 text-rose-700";
            }
          }

          const optionFeedbackMap = new Map<number, OptionFeedbackOut>(
            (feedback?.options ?? []).map((opt) => [opt.id, opt])
          );

          return (
            <Card key={question.id}>
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-sm font-semibold text-slate-900">
                      {`Câu ${index + 1}/${data.questions.length}`}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                      {skillName}
                    </span>
                  </div>
                  <span
                    className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadgeClass}`}
                  >
                    {statusLabel}
                  </span>
                </div>

                {question.passage ? (
                  <PassageBlock content={question.passage.content} />
                ) : null}

                <p className="whitespace-pre-line break-words text-base font-medium text-slate-900">
                  {question.content}
                </p>

                <div className="space-y-2.5">
                  {question.options.map((option) => {
                    const optFeedback = optionFeedbackMap.get(option.id) ?? null;
                    const isCorrect = optFeedback?.is_correct ?? false;
                    const isSelected = answer?.selected_option_id === option.id;

                    return (
                      <div
                        key={option.id}
                        className={`rounded-xl border p-3.5 ${getOptionContainerClasses(
                          {
                            hasFeedback: feedback !== null,
                            isCorrect,
                            isSelected,
                          }
                        )}`}
                      >
                        <div className="flex flex-wrap items-start justify-between gap-2">
                          <div className="min-w-0 flex-1 break-words text-sm">
                            <span className="mr-1.5 font-semibold">
                              {`${option.label}.`}
                            </span>
                            <span>{option.content}</span>
                          </div>
                          {feedback ? (
                            <OptionStatusBadges
                              isSelected={isSelected}
                              isCorrect={isCorrect}
                            />
                          ) : null}
                        </div>

                        {optFeedback?.rationale ? (
                          <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                            {optFeedback.rationale}
                          </p>
                        ) : null}
                      </div>
                    );
                  })}
                </div>

                {feedback ? (
                  <FeedbackDetailsBlock
                    explanation={feedback.explanation}
                    masteryLine={masteryLine}
                  />
                ) : null}
              </div>
            </Card>
          );
        })}
      </div>
    </div>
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
            <Link
              to="/practice"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              Quay lại luyện tập
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  if (!data) {
    return <SessionNotFoundView />;
  }

  if (data.session.finished_at !== null) {
    if (data.result === null) {
      return (
        <Card title="Phiên luyện tập">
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
              <Link
                to="/practice"
                className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
              >
                Quay lại luyện tập
              </Link>
            </div>
          </div>
        </Card>
      );
    }

    return (
      <SessionResultView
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
      <Card title="Phiên luyện tập">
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
            <Link
              to="/practice"
              className="inline-flex items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 shadow-xs transition-colors hover:bg-slate-50"
            >
              Quay lại luyện tập
            </Link>
          </div>
        </div>
      </Card>
    );
  }

  const total = questions.length;
  const displayIndex = questions.findIndex((q) => q.id === currentQuestion.id);
  const progressPercent = Math.round(((displayIndex + 1) / total) * 100);
  const submittedFeedback =
    answersByQuestionId.get(currentQuestion.id) ?? null;
  const hasMoreUnanswered = questions.some(
    (q) => q.id !== currentQuestion.id && !answersByQuestionId.has(q.id)
  );
  const displayedSelectedOptionId = submittedFeedback
    ? submittedFeedback.selected_option_id
    : selectedOptionId;
  const skillName = getSkillDisplayName(currentQuestion);

  const isMutating = submitMutation.isPending || finishMutation.isPending;
  const isTransitioningToResult =
    finishMutation.isSuccess && sessionQuery.isFetching;
  const isActionLocked = isMutating || isTransitioningToResult;
  const isRadioLocked = submittedFeedback !== null || isActionLocked;

  const optionFeedbackMap = new Map<number, OptionFeedbackOut>(
    (submittedFeedback?.options ?? []).map((opt) => [opt.id, opt])
  );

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

  const masteryLine = submittedFeedback
    ? formatMasteryChange(
        skillName,
        submittedFeedback.mastery_before,
        submittedFeedback.mastery_after
      )
    : null;

  return (
    <div className="space-y-6">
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

      <Card>
        <div className="space-y-5">
          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-semibold tabular-nums text-slate-900">
                  {`Câu ${displayIndex + 1}/${total}`}
                </span>
                <span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                  {skillName}
                </span>
              </div>
              <span className="text-xs font-medium tabular-nums text-slate-500">
                {`Đã nộp ${data.answers.length}/${total}`}
              </span>
            </div>

            <div
              className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Tiến độ câu ${displayIndex + 1} trên ${total}`}
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>

          {currentQuestion.passage ? (
            <PassageBlock content={currentQuestion.passage.content} />
          ) : null}

          <p className="whitespace-pre-line break-words text-base font-medium leading-relaxed text-slate-900">
            {currentQuestion.content}
          </p>

          <fieldset disabled={isRadioLocked} className="space-y-2.5">
            <legend className="sr-only">Chọn đáp án</legend>
            {currentQuestion.options.map((option) => {
              const optFeedback = optionFeedbackMap.get(option.id) ?? null;
              const isCorrect = optFeedback?.is_correct ?? false;
              const isSelected = displayedSelectedOptionId === option.id;

              return (
                <label
                  key={option.id}
                  className={`block rounded-xl border p-3.5 transition-colors ${
                    isRadioLocked ? "cursor-default" : "cursor-pointer"
                  } ${getOptionContainerClasses({
                    hasFeedback: submittedFeedback !== null,
                    isCorrect,
                    isSelected,
                  })}`}
                >
                  <div className="flex items-start gap-3">
                    <input
                      type="radio"
                      name={`question-${currentQuestion.id}`}
                      value={option.id}
                      checked={isSelected}
                      disabled={isRadioLocked}
                      onChange={() => {
                        setSelectedOptionId(option.id);
                        setConfirmFinishEarly(false);
                        if (submitMutation.isError) {
                          submitMutation.reset();
                        }
                      }}
                      className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-indigo-600 focus:ring-indigo-500"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <span className="min-w-0 flex-1 break-words text-sm">
                          <span className="mr-1.5 font-semibold">
                            {`${option.label}.`}
                          </span>
                          <span>{option.content}</span>
                        </span>
                        {submittedFeedback ? (
                          <OptionStatusBadges
                            isSelected={isSelected}
                            isCorrect={isCorrect}
                          />
                        ) : null}
                      </div>

                      {optFeedback?.rationale ? (
                        <p className="whitespace-pre-line text-xs leading-relaxed text-slate-700">
                          {optFeedback.rationale}
                        </p>
                      ) : null}
                    </div>
                  </div>
                </label>
              );
            })}
          </fieldset>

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

          {submittedFeedback ? (
            <div className="space-y-4">
              <SubmissionStatusBanner feedback={submittedFeedback} />
              <FeedbackDetailsBlock
                explanation={submittedFeedback.explanation}
                masteryLine={masteryLine}
              />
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
                  Nộp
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
                Kết thúc sớm
              </Button>
            </div>
          )}

          {confirmFinishEarly && (!submittedFeedback || hasMoreUnanswered) ? (
            <Alert variant="info" title="Xác nhận kết thúc sớm">
              <div className="space-y-3">
                <p>Kết thúc phiên? Các câu chưa làm sẽ tính là sai</p>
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
        </div>
      </Card>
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
