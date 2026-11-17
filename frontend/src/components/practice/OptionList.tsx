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
      return "border-sage bg-sage-soft/80 text-ink";
    }
    if (isSelected) {
      return "border-rose-400 bg-rose-50/90 text-rose-950";
    }
    return "border-line bg-paper/70 text-ink-2";
  }

  if (isSelected) {
    return "border-accent bg-accent-soft/80 text-ink shadow-xs";
  }

  return "border-line bg-paper-2 text-ink hover:border-accent/50 hover:bg-paper";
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
          className={`rounded border px-2 py-0.5 font-mono text-[10px] tracking-[0.06em] uppercase ${
            isCorrect
              ? "border-sage/40 bg-sage-soft text-sage"
              : "border-rose-300 bg-rose-100/80 text-rose-800"
          }`}
        >
          Bạn chọn
        </span>
      ) : null}
      {isCorrect ? (
        <span className="rounded border border-sage/40 bg-sage-soft px-2 py-0.5 font-mono text-[10px] tracking-[0.06em] text-sage uppercase">
          Đáp án đúng
        </span>
      ) : null}
    </div>
  );
}

function OptionHeader({
  option,
  index,
  hasFeedback,
  isSelected,
  isCorrect,
  showShortcut,
}: {
  option: PracticeOptionOut;
  index: number;
  hasFeedback: boolean;
  isSelected: boolean;
  isCorrect: boolean;
  showShortcut?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-start justify-between gap-2">
      <span className="min-w-0 flex-1 break-words text-[14.5px] leading-snug">
        <span className="mr-2 font-mono text-[12px] font-semibold text-accent-deep">
          ({option.label})
        </span>
        <span>{option.content}</span>
      </span>
      {hasFeedback ? (
        <OptionStatusBadges isSelected={isSelected} isCorrect={isCorrect} />
      ) : showShortcut ? (
        <kbd className="kbd-hint hidden sm:inline-flex" aria-hidden="true">
          {index + 1}
        </kbd>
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
        {options.map((option, index) => {
          const optFeedback = optionFeedbackMap.get(option.id) ?? null;
          const isCorrect = optFeedback?.is_correct ?? false;
          const isSelected = selectedOptionId === option.id;

          return (
            <label
              key={option.id}
              className={`block rounded-xl border p-3.5 transition-all duration-150 ${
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
                  className="mt-1 h-4 w-4 shrink-0 border-slate-300 text-accent focus:ring-accent"
                />
                <div className="min-w-0 flex-1 space-y-1.5">
                  <OptionHeader
                    option={option}
                    index={index}
                    hasFeedback={hasFeedback}
                    isSelected={isSelected}
                    isCorrect={isCorrect}
                    showShortcut={!isRadioLocked}
                  />
                  {optFeedback?.rationale ? (
                    <p className="whitespace-pre-line text-xs leading-relaxed text-ink-2">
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
      {options.map((option, index) => {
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
              index={index}
              hasFeedback={hasFeedback}
              isSelected={isSelected}
              isCorrect={isCorrect}
            />
            {optFeedback?.rationale ? (
              <p className="mt-2 whitespace-pre-line text-xs leading-relaxed text-ink-2">
                {optFeedback.rationale}
              </p>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
