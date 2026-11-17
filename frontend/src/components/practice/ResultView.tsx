import { useState } from "react";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../../api/errors";
import type {
  PracticeSessionDetailOut,
  PracticeSessionFinishOut,
  QuestionFeedbackOut,
  SubmitAnswerOut,
} from "../../api/types";
import { MODE_LABELS, UNIT_TEST_PASS_PERCENT, isTestMode } from "../../lib/course";
import { courseTabPath, learnPath } from "../../lib/learn";
import { formatDateTimeHCM, formatDurationMMSS, toPercentage } from "../../lib/format";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { ArrowRight, PageHead, ghostBtn, primaryBtn } from "../ui/concept";
import { QuestionCard } from "./QuestionCard";

interface SessionResultViewProps {
  data: PracticeSessionDetailOut;
  result: PracticeSessionFinishOut;
  isRefreshing: boolean;
  refreshError: unknown;
  onRetryRefresh: () => void;
}

type Outcome = "correct" | "wrong" | "skipped" | "unanswered";

const OUTCOME_STYLE: Record<Outcome, string> = {
  correct: "border-accent bg-accent-soft text-accent-deep",
  wrong: "border-rose-300 bg-rose-50 text-rose-700",
  skipped: "border-line bg-paper-3 text-ink-3",
  unanswered: "border-dashed border-line bg-paper-2 text-ink-3",
};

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
  const wrongCount = Math.max(0, result.answered - result.correct);
  const isMock = isTestMode(data.session.mode);
  const isUnitTest = data.session.mode === "unit_test";
  const isPlacement = data.session.mode === "placement";
  const predicted = data.session.predicted_correct ?? null;
  const predictedSd = data.session.predicted_sd ?? null;
  const scorePercent = Math.round(result.score);
  const usedSeconds =
    (Date.parse(result.finished_at) - Date.parse(result.started_at)) / 1000;

  const outcomeOf = (questionId: number): Outcome => {
    const answer = answerByQuestionId.get(questionId);
    if (!answer) return "unanswered";
    if (answer.selected_option_id === null) return "skipped";
    return answer.is_correct ? "correct" : "wrong";
  };
  const notCorrect = data.questions.filter(
    (q) => outcomeOf(q.id) !== "correct"
  ).length;
  const [filter, setFilter] = useState<"all" | "mistakes">(
    notCorrect > 0 ? "mistakes" : "all"
  );
  const shown = data.questions
    .map((question, index) => ({ question, index }))
    .filter(
      ({ question }) => filter === "all" || outcomeOf(question.id) !== "correct"
    );

  const weakest = [...result.by_skill]
    .filter((s) => s.total > 0)
    .sort((a, b) => a.correct / a.total - b.correct / b.total)[0];

  return (
    <div>
      {refreshError ? (
        <div className="pt-6">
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
        </div>
      ) : null}

      <PageHead
        over={`Kết quả · ${MODE_LABELS[data.session.mode]}`}
        title={
          <>
            Đúng <em className="font-normal text-accent italic">{result.correct}</em>
            <span className="text-ink-3">/{result.total}</span> câu
          </>
        }
        sub={`${formatDateTimeHCM(result.started_at)} · làm trong ${formatDurationMMSS(usedSeconds)}${
          isUnitTest
            ? scorePercent >= UNIT_TEST_PASS_PERCENT
              ? " · Đạt"
              : ` · Chưa đạt (cần ${UNIT_TEST_PASS_PERCENT}%)`
            : ""
        }${
          predicted !== null
            ? ` · dự đoán trước khi thi ${predicted.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ± ${(predictedSd ?? 0).toLocaleString("vi-VN", { maximumFractionDigits: 1 })} câu`
            : ""
        }${isPlacement ? " · năng lực ban đầu đã được xếp theo kết quả này" : ""}`}
        side={
          <>
            {isPlacement ? (
              <Link to="/" className={primaryBtn}>
                Vào học <ArrowRight />
              </Link>
            ) : isMock ? (
              <Link to={courseTabPath(data.session.subject_id, "kiem-tra")} className={primaryBtn}>
                Về Kiểm tra <ArrowRight />
              </Link>
            ) : (
              <Link to={courseTabPath(data.session.subject_id, "luyen-tap")} className={primaryBtn}>
                Về Luyện tập <ArrowRight />
              </Link>
            )}
            <Link to={courseTabPath(data.session.subject_id, "nang-luc")} className={ghostBtn}>
              Xem năng lực
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 border-b border-line sm:grid-cols-5">
        {[
          { v: `${scorePercent}`, u: "%", l: "Điểm" },
          { v: `${toPercentage(result.accuracy)}`, u: "%", l: "Chính xác (câu đã chọn)" },
          { v: `${result.correct}`, u: "câu", l: "Đúng" },
          { v: `${wrongCount}`, u: "câu", l: "Sai" },
          {
            v: `${result.skipped + result.unanswered}`,
            u: "câu",
            l: "Bỏ qua / chưa làm",
          },
        ].map((m) => (
          <div
            key={m.l}
            className="border-line px-5 py-5 first:pl-0 sm:border-l sm:first:border-l-0"
          >
            <div className="flex items-baseline gap-1 font-serif text-[2rem] leading-none font-medium tracking-tight">
              {m.v}
              <span className="text-base text-ink-2">{m.u}</span>
            </div>
            <div className="mono-label mt-2">{m.l}</div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-8 pt-10 lg:grid-cols-[1fr_320px]">
        <section className="panel overflow-hidden">
          <div className="flex flex-wrap items-baseline justify-between gap-3 px-6 pt-5 pb-3">
            <h2 className="font-serif text-[1.45rem] leading-tight font-medium">
              Theo bài
            </h2>
            {weakest && weakest.correct < weakest.total ? (
              <span className="font-mono text-[11px] text-gold">
                Yếu nhất: {weakest.skill_name}
              </span>
            ) : null}
          </div>
          {result.by_skill.length === 0 ? (
            <p className="border-t border-line-soft px-6 py-6 text-sm text-ink-3">
              Chưa có dữ liệu theo bài.
            </p>
          ) : (
            result.by_skill.map((s) => {
              const pct = s.total ? Math.round((100 * s.correct) / s.total) : 0;
              const avgSec = s.avg_time_spent_ms > 0 ? Math.round(s.avg_time_spent_ms / 1000) : null;
              const skillRef = { id: s.skill_id, subject_id: data.session.subject_id };
              return (
                <div
                  key={s.skill_id}
                  className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-soft px-6 py-3.5"
                >
                  <div className="min-w-[180px] flex-1">
                    <div className="font-medium text-ink">{s.skill_name}</div>
                    <div className="mt-0.5 font-mono text-[10.5px] text-ink-3">
                      {pct}% đúng
                      {avgSec !== null ? ` · trung bình ${avgSec}s/câu` : ""}
                      {s.skipped > 0 ? ` · bỏ qua ${s.skipped}` : ""}
                    </div>
                  </div>
                  <div className="flex w-40 items-center gap-2.5">
                    <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent/15">
                      <div
                        className={`h-full rounded-full ${
                          pct >= 80 ? "bg-sage" : pct >= 50 ? "bg-accent" : "bg-gold"
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                    <span className="w-12 text-right font-mono text-[11px] text-ink-2">
                      {s.correct}/{s.total}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <Link
                      to={learnPath(skillRef, "ly-thuyet")}
                      className="rounded-full border border-line bg-paper px-2.5 py-1 font-mono text-[10px] text-ink-2 hover:border-accent hover:text-accent-deep"
                    >
                      Lý thuyết
                    </Link>
                    <Link
                      to={learnPath(skillRef, "bai-tap")}
                      className="rounded-full border border-accent/40 bg-paper-2 px-2.5 py-1 font-mono text-[10px] text-accent-deep hover:border-accent hover:bg-accent-soft"
                    >
                      Luyện lại
                    </Link>
                  </div>
                </div>
              );
            })
          )}
        </section>

        <aside className="panel p-5">
          <div className="mono-label mb-3 !text-[10px]">Phiếu trả lời</div>
          <div className="grid grid-cols-5 gap-2">
            {data.questions.map((q, i) => (
              <a
                key={q.id}
                href={`#cau-${i + 1}`}
                onClick={() => setFilter("all")}
                className={`flex h-9 items-center justify-center rounded-lg border font-mono text-[12px] ${OUTCOME_STYLE[outcomeOf(q.id)]}`}
              >
                {i + 1}
              </a>
            ))}
          </div>
          <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 font-mono text-[10.5px] text-ink-3">
            {(
              [
                ["correct", "Đúng"],
                ["wrong", "Sai"],
                ["skipped", "Bỏ qua"],
                ["unanswered", "Chưa làm"],
              ] as const
            ).map(([k, label]) => (
              <span key={k} className="flex items-center gap-1.5">
                <span className={`inline-block h-3 w-3 rounded border ${OUTCOME_STYLE[k]}`} />
                {label}
              </span>
            ))}
          </div>
        </aside>
      </div>

      <section className="pt-12">
        <div className="mb-5 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <h2 className="font-serif text-[1.6rem] leading-tight font-medium">
            Đáp án và giải thích
          </h2>
          <div className="flex rounded-full border border-line bg-paper-2 p-1 font-mono text-[11px]">
            {(
              [
                ["mistakes", `Câu chưa đúng · ${notCorrect}`],
                ["all", `Tất cả · ${data.questions.length}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`cursor-pointer rounded-full px-3.5 py-1.5 tracking-wide ${
                  filter === k ? "bg-accent text-white" : "text-ink-2 hover:text-accent-deep"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        {shown.length === 0 ? (
          <p className="py-8 text-center text-ink-2">Làm đúng hết. Rất tốt!</p>
        ) : (
          <div className="space-y-4">
            {shown.map(({ question, index }) => {
              const answer = answerByQuestionId.get(question.id) ?? null;
              const unansweredFeedback =
                unansweredFeedbackByQuestionId.get(question.id) ?? null;
              const feedback: QuestionFeedbackOut | null =
                answer ?? unansweredFeedback;
              return (
                <div key={question.id} id={`cau-${index + 1}`} className="scroll-mt-24">
                  <QuestionCard
                    question={question}
                    questionNumber={index + 1}
                    totalQuestions={data.questions.length}
                    selectedOptionId={answer?.selected_option_id ?? null}
                    answer={answer}
                    feedback={feedback}
                    showStatusBadge
                  />
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}

export { SessionResultView as ResultView };
