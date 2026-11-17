import {
  BookOpen,
  CheckCircle2,
  HelpCircle,
  Lightbulb,
  MinusCircle,
  Sparkles,
  TrendingDown,
  TrendingUp,
  XCircle,
} from "lucide-react";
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

function getDifficultyBadge(difficulty: number): {
  label: string;
  className: string;
} {
  if (difficulty <= 1) {
    return {
      label: "Cơ bản",
      className: "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-500/20",
    };
  }
  if (difficulty === 2) {
    return {
      label: "Trung bình",
      className: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-500/20",
    };
  }
  return {
    label: "Nâng cao",
    className:
      "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-500/20",
  };
}

function getAnswerStatusBadge(answer: SubmitAnswerOut | null): {
  label: string;
  className: string;
  Icon: typeof CheckCircle2;
} {
  if (!answer) {
    return {
      label: "Chưa làm",
      className:
        "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
      Icon: HelpCircle,
    };
  }
  if (answer.selected_option_id === null) {
    return {
      label: "Bỏ qua",
      className:
        "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-500/20",
      Icon: MinusCircle,
    };
  }
  if (answer.is_correct) {
    return {
      label: "Đúng",
      className:
        "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-500/20",
      Icon: CheckCircle2,
    };
  }
  return {
    label: "Sai",
    className: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-500/20",
    Icon: XCircle,
  };
}

function PassageBlock({
  content,
  splitMode,
}: {
  content: string;
  splitMode: boolean;
}) {
  return (
    <div
      className={`rounded-2xl border border-slate-200/90 bg-slate-50/80 p-5 ${
        splitMode ? "lg:sticky lg:top-22 lg:max-h-[70vh] lg:overflow-y-auto" : ""
      }`}
    >
      <div className="mb-3 flex items-center gap-2 border-b border-slate-200/70 pb-2.5">
        <BookOpen className="h-4 w-4 text-indigo-600" aria-hidden="true" />
        <p className="text-xs font-bold uppercase tracking-wider text-slate-600">
          Đoạn văn đọc hiểu (Reading Passage)
        </p>
      </div>
      <p className="whitespace-pre-line text-sm leading-7 text-slate-800 sm:text-[15px]">
        {content}
      </p>
    </div>
  );
}

function MasteryDeltaBanner({
  skillName,
  masteryBefore,
  masteryAfter,
}: {
  skillName: string;
  masteryBefore: number;
  masteryAfter: number;
}) {
  const beforePct = toPercentage(masteryBefore);
  const afterPct = toPercentage(masteryAfter);
  const delta = afterPct - beforePct;
  const isPositive = delta >= 0;

  return (
    <div className="rounded-xl border border-indigo-200/80 bg-white p-3.5 shadow-2xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
          <span className="text-xs font-bold text-slate-700">
            {`Cập nhật năng lực BKT · ${skillName}`}
          </span>
        </div>

        <div className="flex items-center gap-2">
          <span className="font-mono text-xs font-bold text-slate-600 tabular-nums">
            {`${beforePct}% → ${afterPct}%`}
          </span>
          <span
            className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-mono text-xs font-extrabold tabular-nums ${
              delta > 0
                ? "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-500/20"
                : delta < 0
                  ? "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-500/20"
                  : "bg-slate-100 text-slate-600"
            }`}
          >
            {isPositive ? (
              <TrendingUp className="h-3 w-3" aria-hidden="true" />
            ) : (
              <TrendingDown className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{delta > 0 ? `+${delta}%` : `${delta}%`}</span>
          </span>
        </div>
      </div>

      <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-slate-100">
        <div
          className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 transition-all duration-500"
          style={{ width: `${afterPct}%` }}
        />
      </div>
    </div>
  );
}

function FeedbackDetailsBlock({
  skillName,
  explanation,
  masteryBefore,
  masteryAfter,
}: {
  skillName: string;
  explanation: string;
  masteryBefore: number | null;
  masteryAfter: number | null;
}) {
  return (
    <div className="space-y-3 rounded-2xl border border-indigo-100 bg-indigo-50/40 p-4 sm:p-5">
      {masteryBefore !== null && masteryAfter !== null ? (
        <MasteryDeltaBanner
          skillName={skillName}
          masteryBefore={masteryBefore}
          masteryAfter={masteryAfter}
        />
      ) : null}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 text-indigo-700">
          <Lightbulb className="h-4 w-4 shrink-0" aria-hidden="true" />
          <p className="text-xs font-bold uppercase tracking-wider">
            Giải thích chi tiết
          </p>
        </div>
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
        {`Bạn đã bỏ qua câu hỏi này. Đáp án đúng là phương án ${feedback.correct_option_label}.`}
      </Alert>
    );
  }
  if (feedback.is_correct) {
    return (
      <Alert variant="success">
        Chính xác! Câu trả lời của bạn hoàn toàn đúng.
      </Alert>
    );
  }
  return (
    <Alert variant="error">
      {`Chưa chính xác. Đáp án đúng là phương án ${feedback.correct_option_label}.`}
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
  const StatusIcon = statusBadge.Icon;
  const difficultyBadge = getDifficultyBadge(question.difficulty);
  const hasPassage = Boolean(question.passage);

  const headerRow = (
    <div className="flex flex-wrap items-center justify-between gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="inline-flex items-center rounded-lg bg-slate-900 px-2.5 py-1 font-mono text-xs font-extrabold tabular-nums text-white">
          {`Câu ${questionNumber}/${totalQuestions}`}
        </span>
        <span
          className={`rounded-full px-3 py-1 text-xs font-bold ${
            props.interactive
              ? "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-500/20"
              : "bg-slate-100 text-slate-700"
          }`}
        >
          {skillName}
        </span>
        <span
          className={`rounded-full px-2.5 py-0.5 text-xs font-semibold ${difficultyBadge.className}`}
        >
          {difficultyBadge.label}
        </span>
      </div>

      {submittedCount !== undefined ? (
        <span className="font-mono text-xs font-bold tabular-nums text-slate-500">
          {`Đã nộp ${submittedCount}/${totalQuestions} câu`}
        </span>
      ) : showStatusBadge ? (
        <span
          className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${statusBadge.className}`}
        >
          <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
          <span>{statusBadge.label}</span>
        </span>
      ) : null}
    </div>
  );

  const questionAndOptionsSection = (
    <div className="space-y-5">
      <div className="rounded-2xl border border-slate-200/80 bg-slate-50/40 p-4 sm:p-5">
        <p className="mb-1.5 text-[11px] font-bold uppercase tracking-wider text-indigo-600">
          Nội dung câu hỏi
        </p>
        <p
          className={`whitespace-pre-line break-words text-base font-bold text-slate-900 sm:text-lg ${
            props.interactive ? "leading-relaxed" : ""
          }`.trim()}
        >
          {question.content}
        </p>
      </div>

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
              skillName={skillName}
              explanation={resolvedFeedback.explanation}
              masteryBefore={answer.mastery_before}
              masteryAfter={answer.mastery_after}
            />
          ) : null}
        </div>
      ) : resolvedFeedback ? (
        <FeedbackDetailsBlock
          skillName={skillName}
          explanation={resolvedFeedback.explanation}
          masteryBefore={answer?.mastery_before ?? null}
          masteryAfter={answer?.mastery_after ?? null}
        />
      ) : null}

      {footer}
    </div>
  );

  return (
    <Card>
      <div className={props.interactive ? "space-y-6" : "space-y-5"}>
        {showProgress ? (
          <div className="space-y-2.5 border-b border-slate-100 pb-4">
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
                className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          </div>
        ) : (
          <div className="border-b border-slate-100 pb-4">{headerRow}</div>
        )}

        {hasPassage && question.passage ? (
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
            <div className="lg:col-span-6">
              <PassageBlock
                content={question.passage.content}
                splitMode={Boolean(props.interactive)}
              />
            </div>
            <div className="lg:col-span-6">{questionAndOptionsSection}</div>
          </div>
        ) : (
          questionAndOptionsSection
        )}
      </div>
    </Card>
  );
}
