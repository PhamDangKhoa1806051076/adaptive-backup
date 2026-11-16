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

function OptionHeader({
  option,
  hasFeedback,
  isSelected,
  isCorrect,
}: {
  option: PracticeOptionOut;
  hasFeedback: boolean;
  isSelected: boolean;
  isCorrect: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <span className="min-w-0 flex-1 break-words text-sm">
        <span className="mr-1.5 font-semibold">{`${option.label}.`}</span>
        <span>{option.content}</span>
      </span>
      {hasFeedback ? (
        <OptionStatusBadges isSelected={isSelected} isCorrect={isCorrect} />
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
      <fieldset disabled={isRadioLocked} className="space-y-2.5">
        <legend className="sr-only">Chọn đáp án</legend>
        {options.map((option) => {
          const optFeedback = optionFeedbackMap.get(option.id) ?? null;
          const isCorrect = optFeedback?.is_correct ?? false;
          const isSelected = selectedOptionId === option.id;

          return (
            <label
              key={option.id}
              className={`block rounded-xl border p-3.5 transition-colors ${
                isRadioLocked ? "cursor-default" : "cursor-pointer"
              } ${getOptionContainerClasses({
                hasFeedback,
                isCorrect,
                isSelected,
              })}`}
            >
              <div className="flex items-start gap-3">
                <input
                  type="radio"
                  name={`question-${questionId}`}
                  value={option.id}
                  checked={isSelected}
                  disabled={isRadioLocked}
                  onChange={() => props.onSelectOption(option.id)}
                  className="mt-0.5 h-4 w-4 shrink-0 border-slate-300 text-indigo-600 focus:ring-indigo-500"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <OptionHeader
                    option={option}
                    hasFeedback={hasFeedback}
                    isSelected={isSelected}
                    isCorrect={isCorrect}
                  />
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
            className={`rounded-xl border p-3.5 ${getOptionContainerClasses({
              hasFeedback,
              isCorrect,
              isSelected,
            })}`}
          >
            <OptionHeader
              option={option}
              hasFeedback={hasFeedback}
              isSelected={isSelected}
              isCorrect={isCorrect}
            />
            {optFeedback?.rationale ? (
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-slate-700">
                {optFeedback.rationale}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
