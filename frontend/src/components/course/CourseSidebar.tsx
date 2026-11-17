import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import type { ChapterView, SkillView } from "../../lib/course";
import {
  coursePath,
  learnPath,
  lessonDone,
  stepsOf,
  type Step,
  type StepKey,
  type StepRef,
} from "../../lib/learn";
import { Icon, LevelIcon } from "../ui/concept";

export const StepIcon = ({ k, size = 17 }: { k: StepKey; size?: number }) => {
  if (k === "video") {
    return (
      <Icon
        size={size}
        d={
          <>
            <rect x="3" y="5" width="18" height="14" rx="3" />
            <path d="M10 9v6l5-3z" fill="currentColor" stroke="none" />
          </>
        }
      />
    );
  }
  if (k === "ly-thuyet") {
    return (
      <Icon
        size={size}
        d={
          <>
            <path d="M6 3h9l4 4v14H6z" />
            <path d="M14 3v5h5M9 12h7M9 16h7" />
          </>
        }
      />
    );
  }
  return <Icon size={size} d={<path d="M4 20h4L18.5 9.5a2.1 2.1 0 0 0-4-4L4 16v4z" />} />;
};

export function StepDot({ status }: { status: Step["status"] }) {
  if (status === 2) {
    return (
      <span className="grid h-4 w-4 flex-none place-items-center rounded-full bg-accent">
        <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="#fff" strokeWidth="3.2" aria-hidden="true">
          <path d="M20 6 9 17l-5-5" />
        </svg>
      </span>
    );
  }
  return (
    <span
      className="h-4 w-4 flex-none rounded-full border-[1.4px]"
      style={
        status === 1
          ? {
              borderColor: "var(--color-accent)",
              background:
                "conic-gradient(var(--color-accent) 0 50%, transparent 0)",
            }
          : { borderColor: "var(--color-slate-300)" }
      }
    />
  );
}

export const Chevron = ({ open }: { open: boolean }) => (
  <Icon size={14} d={<path d={open ? "M6 15l6-6 6 6" : "M6 9l6 6 6-6"} />} />
);

function firstOpenStep(view: SkillView): StepKey {
  const steps = stepsOf(view);
  return (steps.find((s) => s.status !== 2) ?? steps[0]).key;
}

function ChapterBlock({
  chapter,
  open,
  onToggle,
  activeSkillId,
  children,
}: {
  chapter: ChapterView;
  open: boolean;
  onToggle: () => void;
  activeSkillId: number | null;
  children?: (view: SkillView) => ReactNode;
}) {
  const done = chapter.skills.filter(lessonDone).length;
  return (
    <div className="border-b border-line-soft last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full cursor-pointer items-center gap-3 px-5 py-3 text-left hover:bg-paper"
      >
        <span className="w-5 font-serif text-[15px] text-accent italic">
          {String(chapter.no).padStart(2, "0")}
        </span>
        <span className="min-w-0 flex-1 text-[14px] font-semibold">{chapter.title}</span>
        <span className="font-mono text-[10.5px] text-ink-3">
          {done}/{chapter.skills.length}
        </span>
        <span className="text-ink-3">
          <Chevron open={open} />
        </span>
      </button>
      {open
        ? chapter.skills.map((v) => {
            const cur = v.skill.id === activeSkillId;
            return (
              <div key={v.skill.id}>
                <Link
                  to={learnPath(v.skill, firstOpenStep(v))}
                  className={`flex items-center gap-2.5 py-2 pr-5 pl-[52px] text-[14px] hover:bg-paper ${
                    cur ? "bg-accent-soft font-semibold text-accent-deep" : ""
                  }`}
                >
                  <LevelIcon level={v.level} />
                  <span className="min-w-0 flex-1">{v.skill.name}</span>
                </Link>
                {children ? children(v) : null}
              </div>
            );
          })
        : null}
    </div>
  );
}

/** Mục lục khi đang học: bài hiện tại với các mục, rồi mục lục cả khóa. */
export function LessonSidebar({
  chapters,
  steps,
  active,
  onHide,
}: {
  chapters: ChapterView[];
  steps: StepRef[];
  active: StepRef;
  onHide: () => void;
}) {
  const courseHref = coursePath(active.view.skill.subject_id);
  const [open, setOpen] = useState<Set<number>>(() => new Set([active.chapter.no]));
  const toggle = (no: number) =>
    setOpen((prev) => {
      const next = new Set(prev);
      if (next.has(no)) next.delete(no);
      else next.add(no);
      return next;
    });
  const views = chapters.flatMap((c) => c.skills);
  const idx = views.findIndex((v) => v.skill.id === active.view.skill.id);
  const prev = idx > 0 ? views[idx - 1] : null;
  const next = idx >= 0 && idx < views.length - 1 ? views[idx + 1] : null;
  const ownSteps = steps.filter((r) => r.view.skill.id === active.view.skill.id);
  const arrow =
    "grid h-8 w-8 flex-none place-items-center rounded-lg text-ink-2 hover:bg-paper-3";
  return (
    <aside className="panel overflow-hidden lg:sticky lg:top-24">
      <div className="flex items-center gap-1.5 border-b border-line px-3.5 py-4">
        {prev ? (
          <Link to={learnPath(prev.skill, firstOpenStep(prev))} className={arrow} aria-label="Bài trước">
            <Icon size={16} d={<path d="M15 6l-6 6 6 6" />} />
          </Link>
        ) : (
          <span className="h-8 w-8" />
        )}
        <div className="min-w-0 flex-1 text-center">
          <div className="font-mono text-[10px] tracking-[0.12em] text-accent uppercase">
            <Link to={courseHref} className="hover:underline">
              Khóa học
            </Link>{" "}
            › Chương {active.chapter.no} · {active.chapter.short}
          </div>
          <div className="mt-1 font-serif text-[19px] leading-snug font-medium">
            Bài {active.lessonNo} · {active.view.short}
          </div>
        </div>
        {next ? (
          <Link to={learnPath(next.skill, firstOpenStep(next))} className={arrow} aria-label="Bài sau">
            <Icon size={16} d={<path d="M9 6l6 6-6 6" />} />
          </Link>
        ) : (
          <span className="h-8 w-8" />
        )}
      </div>
      {ownSteps.map((r) => {
        const on = r.step.key === active.step.key;
        return (
          <Link
            key={r.step.key}
            to={learnPath(r.view.skill, r.step.key)}
            aria-current={on ? "page" : undefined}
            className={`relative flex items-center gap-3 border-b border-line-soft py-3.5 pr-5 pl-6 text-[14.5px] ${
              on
                ? "bg-accent-soft font-semibold text-accent-deep before:absolute before:inset-y-0 before:left-0 before:w-[3px] before:bg-accent"
                : "text-ink-2 hover:bg-paper"
            }`}
          >
            <span className={on ? "text-accent" : "text-ink-3"}>
              <StepIcon k={r.step.key} />
            </span>
            <span className="flex-1">{r.step.label}</span>
            <span className="font-mono text-[10px] font-normal text-ink-3">{r.step.meta}</span>
            <StepDot status={r.step.status} />
          </Link>
        );
      })}
      <div className="flex items-center justify-between px-5 pt-4 pb-1.5">
        <span className="mono-label !mt-0 !text-[10px]">Cả khóa</span>
        <button
          type="button"
          onClick={onHide}
          className="cursor-pointer font-mono text-[10.5px] tracking-wide text-accent-deep hover:underline"
        >
          Ẩn mục lục ←
        </button>
      </div>
      <div className="hidden lg:block">
        {chapters.map((c) => (
          <ChapterBlock
            key={c.no}
            chapter={c}
            open={open.has(c.no)}
            onToggle={() => toggle(c.no)}
            activeSkillId={active.view.skill.id}
          />
        ))}
      </div>
      <div className="px-5 pb-4 lg:hidden">
        <Link to={courseHref} className="font-mono text-[11px] text-accent-deep hover:underline">
          Xem mục lục khóa học
        </Link>
      </div>
    </aside>
  );
}
