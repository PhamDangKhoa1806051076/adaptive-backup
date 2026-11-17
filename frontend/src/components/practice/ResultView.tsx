import {
  Award,
  BarChart3,
  CheckCircle2,
  Clock,
  HelpCircle,
  MinusCircle,
  RotateCcw,
  Target,
  XCircle,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../../api/errors";
import type {
  PracticeMode,
  PracticeSessionDetailOut,
  PracticeSessionFinishOut,
  QuestionFeedbackOut,
  SubmitAnswerOut,
} from "../../api/types";
import { formatDateTimeHCM, toPercentage } from "../../lib/format";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { LinkButton } from "../ui/LinkButton";
import { QuestionCard } from "./QuestionCard";

type ReviewFilter = "all" | "correct" | "wrong" | "skipped";

const SESSION_MODE_BADGES: Record<
  PracticeMode,
  { label: string; badgeClass: string }
> = {
  adaptive: {
    label: "Luyện thông minh AI",
    badgeClass:
      "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-500/20",
  },
  practice: {
    label: "Luyện tập theo kỹ năng",
    badgeClass:
      "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
  },
};

function formatSeconds(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) {
    return "0s";
  }
  const sec = Math.round(ms / 100) / 10;
  return `${sec}s`;
}

function AccuracyRingGauge({ percent }: { percent: number }) {
  const radius = 46;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;
  const strokeColor =
    clamped >= 80 ? "#10b981" : clamped >= 50 ? "#4f46e5" : "#f59e0b";

  return (
    <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
      <svg
        className="h-32 w-32 -rotate-90"
        viewBox="0 0 112 112"
        aria-hidden="true"
      >
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="transparent"
          stroke="#e2e8f0"
          strokeWidth="10"
        />
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="transparent"
          stroke={strokeColor}
          strokeWidth="10"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
          {`${clamped}%`}
        </span>
        <span className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
          Chính xác
        </span>
      </div>
    </div>
  );
}

interface SessionResultViewProps {
  data: PracticeSessionDetailOut;
  result: PracticeSessionFinishOut;
  isRefreshing: boolean;
  refreshError: unknown;
  onRetryRefresh: () => void;
}

function SessionResultView({
  data,
  result,
  isRefreshing,
  refreshError,
  onRetryRefresh,
}: SessionResultViewProps) {
  const [reviewFilter, setReviewFilter] = useState<ReviewFilter>("all");

  const answerByQuestionId = new Map<number, SubmitAnswerOut>(
    data.answers.map((answer) => [answer.question_id, answer])
  );
  const unansweredFeedbackByQuestionId = new Map<number, QuestionFeedbackOut>(
    data.unanswered_feedbacks.map((fb) => [fb.question_id, fb])
  );
  const accuracyPercent = toPercentage(result.accuracy);
  const wrongCount = Math.max(0, result.answered - result.correct);
  const skippedOrUnansweredCount = result.skipped + result.unanswered;
  const modeBadge = SESSION_MODE_BADGES[data.session.mode];

  const indexedQuestions = data.questions.map((question, idx) => {
    const answer = answerByQuestionId.get(question.id) ?? null;
    const isCorrect = Boolean(
      answer && answer.selected_option_id !== null && answer.is_correct
    );
    const isWrong = Boolean(
      answer && answer.selected_option_id !== null && !answer.is_correct
    );
    const isSkipped = !answer || answer.selected_option_id === null;
    return {
      question,
      questionNumber: idx + 1,
      answer,
      isCorrect,
      isWrong,
      isSkipped,
    };
  });

  const filteredQuestions = indexedQuestions.filter((item) => {
    if (reviewFilter === "correct") {
      return item.isCorrect;
    }
    if (reviewFilter === "wrong") {
      return item.isWrong;
    }
    if (reviewFilter === "skipped") {
      return item.isSkipped;
    }
    return true;
  });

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
        icon={<Award className="h-5 w-5" aria-hidden="true" />}
        title="Tổng kết phiên luyện tập"
        description={`Bắt đầu: ${formatDateTimeHCM(result.started_at)} • Kết thúc: ${formatDateTimeHCM(result.finished_at)}`}
        headerAction={
          <span
            className={`inline-flex items-center rounded-full px-3 py-1 text-xs font-bold ${modeBadge.badgeClass}`}
          >
            {modeBadge.label}
          </span>
        }
      >
        <div className="space-y-6">
          <div className="flex flex-col items-center gap-6 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-indigo-50/50 via-white to-slate-50/70 p-6 md:flex-row">
            <AccuracyRingGauge percent={accuracyPercent} />

            <div className="flex-1 space-y-4 w-full">
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <div className="rounded-xl border border-indigo-100 bg-indigo-50/80 px-4 py-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                    Điểm số đạt được
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-indigo-950">
                    {result.score}
                  </p>
                </div>
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/80 px-4 py-3">
                  <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                    Độ chính xác
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-emerald-950">
                    {`${accuracyPercent}%`}
                  </p>
                </div>
                <div className="col-span-2 rounded-xl border border-slate-200 bg-white px-4 py-3 sm:col-span-1">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                    Câu đúng / Tổng
                  </p>
                  <p className="mt-1 font-mono text-2xl font-extrabold tabular-nums text-slate-900">
                    {`${result.correct}/${result.total}`}
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 sm:grid-cols-5">
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <CheckCircle2
                    className="h-4 w-4 shrink-0 text-emerald-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      Đúng
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-emerald-700">
                      {result.correct}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <XCircle
                    className="h-4 w-4 shrink-0 text-rose-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">Sai</p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-rose-700">
                      {wrongCount}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <MinusCircle
                    className="h-4 w-4 shrink-0 text-amber-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      Bỏ qua
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-amber-700">
                      {result.skipped}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5">
                  <HelpCircle
                    className="h-4 w-4 shrink-0 text-slate-400"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      Chưa làm
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-slate-700">
                      {result.unanswered}
                    </p>
                  </div>
                </div>
                <div className="col-span-2 flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-3 py-2.5 sm:col-span-1">
                  <Target
                    className="h-4 w-4 shrink-0 text-indigo-600"
                    aria-hidden="true"
                  />
                  <div>
                    <p className="text-[11px] font-medium text-slate-500">
                      Tổng câu
                    </p>
                    <p className="font-mono text-sm font-extrabold tabular-nums text-slate-900">
                      {result.total}
                    </p>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <LinkButton to="/practice">
              <RotateCcw className="h-4 w-4" aria-hidden="true" />
              <span>Luyện phiên tiếp theo</span>
            </LinkButton>
            <LinkButton to="/mastery" variant="outline">
              <BarChart3 className="h-4 w-4 text-indigo-600" aria-hidden="true" />
              <span>Xem phân tích năng lực BKT</span>
            </LinkButton>
            <LinkButton to="/" variant="ghost">
              <span>Về bảng điều khiển</span>
            </LinkButton>
          </div>
        </div>
      </Card>

      <Card
        icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
        title="Phân tích hiệu suất theo kỹ năng"
        description="Chi tiết độ chính xác và thời gian suy nghĩ trung bình ở từng kỹ năng trong phiên"
      >
        {result.by_skill.length === 0 ? (
          <Alert variant="info">Chưa có dữ liệu thống kê theo kỹ năng.</Alert>
        ) : (
          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-xs font-bold uppercase tracking-wider text-slate-400">
                  <th scope="col" className="py-3 pr-4">
                    Kỹ năng
                  </th>
                  <th scope="col" className="px-3 py-3">
                    Độ chính xác
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-3 text-right"
                  >
                    Đúng / Tổng
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-3 text-right"
                  >
                    Bỏ qua
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap px-3 py-3 text-right"
                  >
                    TG trung bình
                  </th>
                  <th
                    scope="col"
                    className="whitespace-nowrap pl-3 py-3 text-right"
                  >
                    Hành động
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {result.by_skill.map((skillRow) => {
                  const rowAcc = toPercentage(skillRow.accuracy);
                  return (
                    <tr
                      key={skillRow.skill_id}
                      className="transition-colors hover:bg-slate-50/70"
                    >
                      <td className="py-3.5 pr-4 font-bold text-slate-900">
                        {skillRow.skill_name}
                      </td>
                      <td className="min-w-[160px] px-3 py-3.5">
                        <div className="flex items-center gap-2.5">
                          <div className="h-2 w-24 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${
                                rowAcc >= 80
                                  ? "bg-emerald-500"
                                  : rowAcc >= 50
                                    ? "bg-indigo-600"
                                    : "bg-amber-500"
                              }`}
                              style={{ width: `${rowAcc}%` }}
                            />
                          </div>
                          <span className="font-mono text-xs font-bold tabular-nums text-slate-800">
                            {`${rowAcc}%`}
                          </span>
                        </div>
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono font-semibold tabular-nums text-slate-700">
                        {`${skillRow.correct}/${skillRow.total}`}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono tabular-nums text-slate-600">
                        {skillRow.skipped + skillRow.unanswered}
                      </td>
                      <td className="whitespace-nowrap px-3 py-3.5 text-right font-mono text-xs tabular-nums text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          {formatSeconds(skillRow.avg_time_spent_ms)}
                        </span>
                      </td>
                      <td className="whitespace-nowrap pl-3 py-3.5 text-right">
                        <Link
                          to={`/practice?skill=${skillRow.skill_id}`}
                          className="inline-flex items-center rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50"
                        >
                          Luyện thêm
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <div className="space-y-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold tracking-tight text-slate-900">
              Chi tiết từng câu hỏi & Giải thích
            </h2>
            <p className="text-xs text-slate-500">
              Xem lại đáp án đúng, giải thích chi tiết và mức thay đổi năng lực
              BKT sau mỗi câu
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { key: "all", label: `Tất cả (${result.total})` },
                { key: "correct", label: `Đúng (${result.correct})` },
                { key: "wrong", label: `Sai (${wrongCount})` },
                {
                  key: "skipped",
                  label: `Bỏ qua / Chưa làm (${skippedOrUnansweredCount})`,
                },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setReviewFilter(tab.key)}
                className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                  reviewFilter === tab.key
                    ? "bg-indigo-600 text-white shadow-2xs"
                    : "bg-white text-slate-600 ring-1 ring-slate-200/80 hover:bg-slate-100"
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        {filteredQuestions.length === 0 ? (
          <Card>
            <p className="py-6 text-center text-sm text-slate-500">
              Không có câu hỏi nào thuộc nhóm lọc này.
            </p>
          </Card>
        ) : (
          filteredQuestions.map(({ question, questionNumber, answer }) => {
            const unansweredFeedback =
              unansweredFeedbackByQuestionId.get(question.id) ?? null;
            const feedback: QuestionFeedbackOut | null =
              answer ?? unansweredFeedback;

            return (
              <QuestionCard
                key={question.id}
                question={question}
                questionNumber={questionNumber}
                totalQuestions={data.questions.length}
                selectedOptionId={answer?.selected_option_id ?? null}
                answer={answer}
                feedback={feedback}
                showStatusBadge
              />
            );
          })
        )}
      </div>
    </div>
  );
}

export { SessionResultView as ResultView };
