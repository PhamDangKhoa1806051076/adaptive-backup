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

const SESSION_MODE_BADGES: Record<
  PracticeMode,
  { label: string; badgeClass: string }
> = {
  adaptive: {
    label: "Luyện thông minh",
    badgeClass: "bg-indigo-50 text-indigo-700",
  },
  practice: {
    label: "Luyện tập theo kỹ năng",
    badgeClass: "bg-slate-100 text-slate-700",
  },
};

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
  const answerByQuestionId = new Map<number, SubmitAnswerOut>(
    data.answers.map((answer) => [answer.question_id, answer])
  );
  const unansweredFeedbackByQuestionId = new Map<number, QuestionFeedbackOut>(
    data.unanswered_feedbacks.map((fb) => [fb.question_id, fb])
  );
  const accuracyPercent = toPercentage(result.accuracy);
  const wrongCount = Math.max(0, result.answered - result.correct);
  const modeBadge = SESSION_MODE_BADGES[data.session.mode];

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
        headerAction={
          <span
            className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold ${modeBadge.badgeClass}`}
          >
            {modeBadge.label}
          </span>
        }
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

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-5">
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Đúng</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-emerald-700">
                {result.correct}
              </p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white px-3.5 py-2.5">
              <p className="text-xs text-slate-500">Sai</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-rose-700">
                {wrongCount}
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
            <div className="col-span-2 rounded-xl border border-slate-200 bg-white px-3.5 py-2.5 sm:col-span-1">
              <p className="text-xs text-slate-500">Tổng số câu</p>
              <p className="mt-0.5 text-base font-semibold tabular-nums text-slate-900">
                {result.total}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <LinkButton to="/practice">Luyện tiếp</LinkButton>
            <LinkButton to="/mastery" variant="outline">
              Xem năng lực
            </LinkButton>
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

          return (
            <QuestionCard
              key={question.id}
              question={question}
              questionNumber={index + 1}
              totalQuestions={data.questions.length}
              selectedOptionId={answer?.selected_option_id ?? null}
              answer={answer}
              feedback={feedback}
              showStatusBadge
            />
          );
        })}
      </div>
    </div>
  );
}

export { SessionResultView as ResultView };
