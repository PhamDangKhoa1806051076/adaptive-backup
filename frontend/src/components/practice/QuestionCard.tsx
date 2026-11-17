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

function getAnswerStatusBadge(answer: SubmitAnswerOut | null): {
  label: string;
  className: string;
} {
  if (!answer) {
    return {
      label: "Chưa làm",
      className: "bg-slate-100 text-slate-700",
    };
  }
  if (answer.selected_option_id === null) {
    return {
      label: "Bỏ qua",
      className: "bg-amber-50 text-amber-800",
    };
  }
  if (answer.is_correct) {
    return {
      label: "Đúng",
      className: "bg-emerald-50 text-emerald-700",
    };
  }
  return {
    label: "Sai",
    className: "bg-rose-50 text-rose-700",
  };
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

function SubmissionStatusBanner({ feedback }: { feedback: SubmitAnswerOut }) {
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
  const masteryLine = answer?.is_rapid_guess
    ? "Trả lời quá nhanh · lượt này không tính vào năng lực"
    : answer
    ? formatMasteryChange(
        skillName,
        answer.mastery_before,
        answer.mastery_after
      )
    : null;
  const progressPercent =
    totalQuestions > 0 ? Math.round((questionNumber / totalQuestions) * 100) : 0;
  const statusBadge = getAnswerStatusBadge(answer);

  const headerRow = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-sm font-semibold tabular-nums text-slate-900">
          {`Câu ${questionNumber}/${totalQuestions}`}
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
            props.interactive
              ? "bg-indigo-50 text-indigo-700"
              : "bg-slate-100 text-slate-600"
          }`}
        >
          {skillName}
        </span>
      </div>
      {submittedCount !== undefined ? (
        <span className="text-xs font-medium tabular-nums text-slate-500">
          {`Đã nộp ${submittedCount}/${totalQuestions}`}
        </span>
      ) : showStatusBadge ? (
        <span
          className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusBadge.className}`}
        >
          {statusBadge.label}
        </span>
      ) : null}
    </div>
  );

  return (
    <Card>
      <div className={props.interactive ? "space-y-5" : "space-y-4"}>
        {showProgress ? (
          <div className="space-y-2">
            {headerRow}
            <div
              className="h-2 w-full overflow-hidden rounded-full bg-slate-100"
              role="progressbar"
              aria-valuenow={progressPercent}
              aria-valuemin={0}
              aria-valuemax={100}
              aria-label={`Tiến độ câu ${questionNumber} trên ${totalQuestions}`}
            >
              <div
                className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        ) : (
          headerRow
        )}

        {question.passage ? (
          <PassageBlock content={question.passage.content} />
        ) : null}

        <p
          className={`whitespace-pre-line break-words text-base font-medium text-slate-900 ${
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
                masteryLine={masteryLine}
              />
            ) : null}
          </div>
        ) : resolvedFeedback ? (
          <FeedbackDetailsBlock
            explanation={resolvedFeedback.explanation}
            masteryLine={masteryLine}
          />
        ) : null}

        {footer}
      </div>
    </Card>
  );
}
