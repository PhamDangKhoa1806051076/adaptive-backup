import { CheckCircle2, XCircle } from "lucide-react";
import type {
  OptionFeedbackOut,
  PracticeOptionOut,
  QuestionFeedbackOut,
} from "../../api/types";

interface OptionListBaseProps {
  questionId: number;
  options: PracticeOptionOut[];
  selectedOptionId: number | null;
  feedback: QuestionFeedbackOut | null;
}

interface InteractiveOptionListProps extends OptionListBaseProps {
  interactive: true;
  disabled?: boolean;
  onSelectOption: (optionId: number) => void;
}

interface ReadOnlyOptionListProps extends OptionListBaseProps {
  interactive?: false;
  disabled?: never;
  onSelectOption?: never;
}

export type OptionListProps =
  | InteractiveOptionListProps
  | ReadOnlyOptionListProps;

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
      return "border-emerald-500 bg-emerald-50/75 text-emerald-950 shadow-2xs ring-1 ring-emerald-500/20";
    }
    if (isSelected) {
      return "border-rose-500 bg-rose-50/75 text-rose-950 shadow-2xs ring-1 ring-rose-500/20";
    }
    return "border-slate-200/80 bg-slate-50/50 text-slate-600 opacity-85";
  }

  if (isSelected) {
    return "border-indigo-600 bg-indigo-50/60 text-slate-900 shadow-xs ring-2 ring-indigo-600/15";
  }

  return "border-slate-200/90 bg-white text-slate-800 hover:border-indigo-300 hover:bg-slate-50/70";
}

function getLabelBadgeClasses({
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
      return "bg-emerald-600 text-white";
    }
    if (isSelected) {
      return "bg-rose-600 text-white";
    }
    return "bg-slate-200/80 text-slate-600";
  }

  if (isSelected) {
    return "bg-indigo-600 text-white shadow-xs";
  }

  return "bg-slate-100 text-slate-700 group-hover:bg-indigo-100 group-hover:text-indigo-700";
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
    <div className="flex flex-wrap items-center gap-1.5">
      {isSelected ? (
        <span
          className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
            isCorrect
              ? "bg-emerald-100 text-emerald-800"
              : "bg-rose-100 text-rose-800"
          }`}
        >
          {isCorrect ? (
            <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          ) : (
            <XCircle className="h-3.5 w-3.5" aria-hidden="true" />
          )}
          <span>Bạn chọn</span>
        </span>
      ) : null}
      {isCorrect ? (
        <span className="inline-flex items-center gap-1 rounded-full bg-emerald-100 px-2.5 py-0.5 text-xs font-bold text-emerald-800">
          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Đáp án đúng</span>
        </span>
      ) : null}
    </div>
  );
}

/** Renders answer options in either interactive radio mode or read-only review mode. */
export function OptionList(props: OptionListProps) {
  const { questionId, options, selectedOptionId, feedback } = props;
  const hasFeedback = feedback !== null;
  const optionFeedbackMap = new Map<number, OptionFeedbackOut>(
    (feedback?.options ?? []).map((opt) => [opt.id, opt])
  );

  if (props.interactive) {
    const isRadioLocked = Boolean(props.disabled);

    return (
      <fieldset disabled={isRadioLocked} className="space-y-3">
        <legend className="sr-only">Chọn đáp án</legend>
        {options.map((option) => {
          const optFeedback = optionFeedbackMap.get(option.id) ?? null;
          const isCorrect = optFeedback?.is_correct ?? false;
          const isSelected = selectedOptionId === option.id;

          return (
            <label
              key={option.id}
              className={`group block rounded-2xl border p-4 transition-all duration-150 ${
                isRadioLocked ? "cursor-default" : "cursor-pointer"
              } ${getOptionContainerClasses({
                hasFeedback,
                isCorrect,
                isSelected,
              })}`}
            >
              <div className="flex items-start gap-3.5">
                <input
                  type="radio"
                  name={`question-${questionId}`}
                  value={option.id}
                  checked={isSelected}
                  disabled={isRadioLocked}
                  onChange={() => props.onSelectOption(option.id)}
                  className="sr-only"
                />
                <span
                  className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-extrabold transition-colors ${getLabelBadgeClasses(
                    {
                      hasFeedback,
                      isCorrect,
                      isSelected,
                    }
                  )}`}
                >
                  {option.label}
                </span>

                <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-relaxed sm:text-base">
                      {option.content}
                    </span>
                    {hasFeedback ? (
                      <OptionStatusBadges
                        isSelected={isSelected}
                        isCorrect={isCorrect}
                      />
                    ) : null}
                  </div>

                  {optFeedback?.rationale ? (
                    <div className="rounded-xl border border-black/5 bg-white/80 px-3 py-2 text-xs leading-relaxed text-slate-700">
                      {optFeedback.rationale}
                    </div>
                  ) : null}
                </div>
              </div>
            </label>
          );
        })}
      </fieldset>
    );
  }

  return (
    <div className="space-y-2.5">
      {options.map((option) => {
        const optFeedback = optionFeedbackMap.get(option.id) ?? null;
        const isCorrect = optFeedback?.is_correct ?? false;
        const isSelected = selectedOptionId === option.id;

        return (
          <div
            key={option.id}
            className={`rounded-2xl border p-4 ${getOptionContainerClasses({
              hasFeedback,
              isCorrect,
              isSelected,
            })}`}
          >
            <div className="flex items-start gap-3.5">
              <span
                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl font-mono text-sm font-extrabold ${getLabelBadgeClasses(
                  {
                    hasFeedback,
                    isCorrect,
                    isSelected,
                  }
                )}`}
              >
                {option.label}
              </span>
              <div className="min-w-0 flex-1 space-y-2 pt-0.5">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <span className="min-w-0 flex-1 break-words text-sm font-semibold leading-relaxed">
                    {option.content}
                  </span>
                  {hasFeedback ? (
                    <OptionStatusBadges
                      isSelected={isSelected}
                      isCorrect={isCorrect}
                    />
                  ) : null}
                </div>

                {optFeedback?.rationale ? (
                  <div className="rounded-xl border border-black/5 bg-white/80 px-3 py-2 text-xs leading-relaxed text-slate-700">
                    {optFeedback.rationale}
                  </div>
                ) : null}
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
}
