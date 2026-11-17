import type { ReactNode } from "react";
import type {
  PracticeQuestionOut,
  QuestionFeedbackOut,
  SubmitAnswerOut,
} from "../../api/types";
import { toPercentage } from "../../lib/format";
import { Alert } from "../ui/Alert";
import { Card } from "../ui/Card";
import { OptionList } from "./OptionList";

interface QuestionCardBaseProps {
  question: PracticeQuestionOut;
  questionNumber: number;
  totalQuestions: number;
  selectedOptionId: number | null;
  answer?: SubmitAnswerOut | null;
  feedback?: QuestionFeedbackOut | null;
  submittedCount?: number;
  showProgress?: boolean;
  showStatusBadge?: boolean;
  showSubmissionBanner?: boolean;
  beforeFeedback?: ReactNode;
  footer?: ReactNode;
}

interface InteractiveQuestionCardProps extends QuestionCardBaseProps {
  interactive: true;
  disabled?: boolean;
  onSelectOption: (optionId: number) => void;
}

interface ReadOnlyQuestionCardProps extends QuestionCardBaseProps {
  interactive?: false;
  disabled?: never;
  onSelectOption?: never;
}

export type QuestionCardProps =
  | InteractiveQuestionCardProps
  | ReadOnlyQuestionCardProps;

const DIFFICULTY_LABELS: Record<number, { label: string; tone: string }> = {
  1: { label: "Cơ bản", tone: "border-sage/30 bg-sage-soft text-sage" },
  2: { label: "Trung bình", tone: "border-accent/30 bg-accent-soft text-accent-deep" },
  3: { label: "Nâng cao", tone: "border-gold/40 bg-gold-soft text-gold" },
};

function getSkillDisplayName(question: PracticeQuestionOut): string {
  return question.skill_name ?? question.skill_code ?? "Kỹ năng";
}

function getAnswerStatusBadge(answer: SubmitAnswerOut | null): {
  label: string;
  className: string;
} {
  if (!answer) {
    return {
      label: "Chưa làm",
      className: "border-line bg-paper text-ink-3",
    };
  }
  if (answer.selected_option_id === null) {
    return {
      label: "Bỏ qua",
      className: "border-gold/40 bg-gold-soft text-gold",
    };
  }
  if (answer.is_correct) {
    return {
      label: "Đúng",
      className: "border-sage/40 bg-sage-soft text-sage",
    };
  }
  return {
    label: "Sai",
    className: "border-rose-300 bg-rose-50 text-rose-700",
  };
}

function PassageBlock({ content, sticky = false }: { content: string; sticky?: boolean }) {
  return (
    <div
      className={`rounded-xl border border-line bg-paper p-5 ${
        sticky ? "lg:sticky lg:top-6" : ""
      }`}
    >
      <div className="mb-2.5 flex items-center justify-between gap-2 border-b border-line-soft pb-2">
        <span className="mono-label !text-[10px]">Đoạn văn · Part 6</span>
        <span className="font-mono text-[10px] text-ink-3">Đọc đoạn văn để chọn đáp án</span>
      </div>
      <p className="whitespace-pre-line text-[14.5px] leading-relaxed text-ink">
        {content}
      </p>
    </div>
  );
}

function MasteryChangeBar({
  skillName,
  before,
  after,
  isRapidGuess,
}: {
  skillName: string;
  before: number | null;
  after: number | null;
  isRapidGuess: boolean;
}) {
  if (isRapidGuess) {
    return (
      <div className="rounded-lg border border-gold/40 bg-gold-soft px-3.5 py-2.5 text-xs text-amber-900">
        <span className="font-mono text-[10px] font-semibold tracking-wider text-gold uppercase">
          Trả lời quá nhanh (Rapid Guess)
        </span>
        <p className="mt-0.5 text-ink-2">
          Lượt trả lời được lưu lại nhưng hệ thống không cập nhật năng lực BKT ở câu này để giữ độ chính xác của mô hình.
        </p>
      </div>
    );
  }
  if (before === null || after === null) return null;
  const pctBefore = toPercentage(before);
  const pctAfter = toPercentage(after);
  const diff = pctAfter - pctBefore;
  const sign = diff > 0 ? `+${diff}%` : `${diff}%`;

  return (
    <div className="rounded-lg border border-line bg-paper-2 px-3.5 py-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className="font-medium text-ink">
          Năng lực BKT · <span className="text-accent-deep">{skillName}</span>
        </span>
        <div className="flex items-center gap-2 font-mono text-[11px]">
          <span className="text-ink-2">
            {pctBefore}% → <b className="text-ink">{pctAfter}%</b>
          </span>
          {diff !== 0 ? (
            <span
              className={`rounded px-1.5 py-0.5 text-[10px] font-semibold ${
                diff > 0
                  ? "bg-sage-soft text-sage"
                  : "bg-gold-soft text-gold"
              }`}
            >
              {sign}
            </span>
          ) : null}
        </div>
      </div>
      <div className="relative mt-2 h-1.5 overflow-hidden rounded-full bg-accent/15">
        <div
          className="h-full rounded-full bg-accent transition-all duration-300"
          style={{ width: `${pctAfter}%` }}
        />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9.5px] text-ink-3">
        <span>0%</span>
        <span>Quen 70%</span>
        <span>Thành thạo 95%</span>
      </div>
    </div>
  );
}

function FeedbackDetailsBlock({
  explanation,
  skillName,
  answer,
}: {
  explanation: string;
  skillName: string;
  answer: SubmitAnswerOut | null;
}) {
  return (
    <div className="space-y-3 rounded-xl border border-line bg-paper p-4">
      {answer ? (
        <MasteryChangeBar
          skillName={skillName}
          before={answer.mastery_before}
          after={answer.mastery_after}
          isRapidGuess={answer.is_rapid_guess}
        />
      ) : null}
      <div className="space-y-1">
        <p className="mono-label !text-[10px]">Giải thích chi tiết</p>
        <p className="whitespace-pre-line text-sm leading-relaxed text-ink">
          {explanation}
        </p>
      </div>
    </div>
  );
}

function SubmissionStatusBanner({ feedback }: { feedback: SubmitAnswerOut }) {
  if (feedback.selected_option_id === null) {
    return (
      <Alert variant="warning">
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

/** Renders a practice or review question card with passage, options, feedback, and actions. */
export function QuestionCard(props: QuestionCardProps) {
  const {
    question,
    questionNumber,
    totalQuestions,
    selectedOptionId,
    answer = null,
    feedback = null,
    submittedCount,
    showProgress = false,
    showStatusBadge = false,
    showSubmissionBanner = false,
    beforeFeedback,
    footer,
  } = props;

  const skillName = getSkillDisplayName(question);
  const resolvedFeedback = feedback ?? answer ?? null;
  const progressPercent =
    totalQuestions > 0 ? Math.round((questionNumber / totalQuestions) * 100) : 0;
  const statusBadge = getAnswerStatusBadge(answer);
  const diffMeta = DIFFICULTY_LABELS[question.difficulty] ?? DIFFICULTY_LABELS[2];
  const partLabel =
    question.passage ? "Part 6 · Đoạn văn" : "Part 5 · Câu đơn";

  const headerRow = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono text-xs font-semibold tabular-nums text-ink">
          {`Câu ${questionNumber}/${totalQuestions}`}
        </span>
        <span className="rounded border border-accent/30 bg-accent-soft px-2 py-0.5 font-mono text-[10.5px] font-medium text-accent-deep">
          {skillName}
        </span>
        <span className="rounded border border-line bg-paper px-2 py-0.5 font-mono text-[10px] text-ink-2">
          {partLabel}
        </span>
        <span
          className={`rounded border px-2 py-0.5 font-mono text-[10px] ${diffMeta.tone}`}
        >
          {diffMeta.label}
        </span>
      </div>
      <div className="flex items-center gap-2">
        <span className="font-mono text-[10px] text-ink-3">{question.code}</span>
        {submittedCount !== undefined ? (
          <span className="font-mono text-[11px] tabular-nums text-ink-2">
            {`Đã nộp ${submittedCount}/${totalQuestions}`}
          </span>
        ) : showStatusBadge ? (
          <span
            className={`inline-flex shrink-0 items-center rounded border px-2 py-0.5 font-mono text-[10px] uppercase ${statusBadge.className}`}
          >
            {statusBadge.label}
          </span>
        ) : null}
      </div>
    </div>
  );

  const questionAndOptions = (
    <div className="space-y-4">
      <p
        className={`whitespace-pre-line break-words text-[16px] font-medium text-ink ${
          props.interactive ? "leading-relaxed" : ""
        }`.trim()}
      >
        {question.content}
      </p>

      {props.interactive ? (
        <OptionList
          interactive
          questionId={question.id}
          options={question.options}
          selectedOptionId={selectedOptionId}
          feedback={resolvedFeedback}
          disabled={props.disabled}
          onSelectOption={props.onSelectOption}
        />
      ) : (
        <OptionList
          questionId={question.id}
          options={question.options}
          selectedOptionId={selectedOptionId}
          feedback={resolvedFeedback}
        />
      )}

      {beforeFeedback}

      {showSubmissionBanner && answer ? (
        <div className="space-y-4">
          <SubmissionStatusBanner feedback={answer} />
          {resolvedFeedback ? (
            <FeedbackDetailsBlock
              explanation={resolvedFeedback.explanation}
              skillName={skillName}
              answer={answer}
            />
          ) : null}
        </div>
      ) : resolvedFeedback ? (
        <FeedbackDetailsBlock
          explanation={resolvedFeedback.explanation}
          skillName={skillName}
          answer={answer}
        />
      ) : null}

      {footer}
    </div>
  );

  return (
    <Card>
      <div className={props.interactive ? "space-y-5" : "space-y-4"}>
        {showProgress ? (
          <div className="space-y-2.5">
            {headerRow}
            <div
              className="h-1.5 w-full overflow-hidden rounded-full bg-accent/15"
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Tiến độ câu ${questionNumber} trên ${totalQuestions}`}
            >
              <div
                className="h-full rounded-full bg-accent transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        ) : (
          headerRow
        )}

        {question.passage ? (
          <div className="grid items-start gap-6 lg:grid-cols-[1.08fr_1fr]">
            <PassageBlock content={question.passage.content} sticky={props.interactive} />
            {questionAndOptions}
          </div>
        ) : (
          questionAndOptions
        )}
      </div>
    </Card>
  );
}
