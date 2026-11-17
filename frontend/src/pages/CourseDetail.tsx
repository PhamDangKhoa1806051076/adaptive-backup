import { useState } from "react";
import { Link, Navigate } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { Chevron, StepDot, StepIcon } from "../components/course/CourseSidebar";
import { UnitTestRow } from "../components/course/UnitTest";
import { CourseAside } from "../components/goals/CourseAside";
import { Alert } from "../components/ui/Alert";
import { LevelIcon } from "../components/ui/concept";
import type { SkillView } from "../lib/course";
import { learnPath, lessonDone, nextStepRef, stepsOf } from "../lib/learn";
import { useCourse, useCourseId } from "../lib/useCourse";

/** Tab Bài học của một khóa: số liệu và mục lục chương → bài → mục. */
export function CourseLessons() {
  const { subject, sid, chapters, steps, prereqs, failedError, pending } = useCourse(
    useCourseId()
  );
  // Chương/bài đang mở; null = chưa chọn, mặc định mở chương và bài đang học
  const [openState, setOpenState] = useState<Set<string> | null>(null);

  if (failedError) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được khóa học">
          {extractApiErrorMessage(failedError, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  if (pending) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  if (!subject) {
    return <Navigate to="/courses" replace />;
  }

  const all = chapters.flatMap((c) => c.skills);
  const byId = new Map(all.map((s) => [s.skill.id, s]));
  const doneLessons = all.filter(lessonDone).length;
  const doneSteps = steps.filter((r) => r.step.status === 2).length;
  const percent = steps.length ? Math.round((100 * doneSteps) / steps.length) : 0;
  const chaptersDone = chapters.filter(
    (c) => c.skills.length > 0 && c.skills.every(lessonDone)
  ).length;
  const current = nextStepRef(steps);

  const defaultOpen = current
    ? new Set([`c${current.chapter.no}`, `s${current.view.skill.id}`])
    : new Set<string>();
  const open = openState ?? defaultOpen;
  const setOpen = (next: Set<string>) => setOpenState(next);
  const toggle = (key: string) => {
    const next = new Set(open);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setOpen(next);
  };
  const allKeys = [
    ...chapters.map((c) => `c${c.no}`),
    ...all.map((s) => `s${s.skill.id}`),
  ];
  const allOpen = allKeys.every((k) => open.has(k));

  const missingPrereqs = (s: SkillView) =>
    (prereqs.get(s.skill.id) ?? [])
      .map((id) => byId.get(id))
      .filter((p): p is SkillView => p !== undefined && p.level < 2);

  return (
    <div>
      <div className="grid grid-cols-2 border-b border-line sm:grid-cols-4">
        {[
          { v: `${percent}`, u: "%", l: "Hoàn thành" },
          { v: `${doneLessons}`, u: `/${all.length}`, l: "Bài đã xong" },
          { v: `${doneSteps}`, u: `/${steps.length}`, l: "Mục đã học" },
          { v: `${chaptersDone}`, u: `/${chapters.length}`, l: "Chương đã xong" },
        ].map((m) => (
          <div key={m.l} className="border-line px-5 py-3.5 first:pl-0 sm:border-l sm:first:border-l-0">
            <div className="flex items-baseline gap-1 font-serif text-[1.7rem] leading-none font-medium tracking-tight">
              {m.v}
              <span className="text-[14px] text-ink-2">{m.u}</span>
            </div>
            <div className="mono-label mt-1.5 !text-[10px]">{m.l}</div>
          </div>
        ))}
      </div>

      <div className="mt-8 grid items-start gap-8 lg:grid-cols-[1fr_300px]">
      <div className="min-w-0">
      <div className="mb-3 flex items-end justify-between gap-4">
        <h2 className="font-serif text-[1.5rem] leading-tight font-medium">Nội dung khóa học</h2>
        <button
          type="button"
          onClick={() => setOpen(allOpen ? new Set() : new Set(allKeys))}
          className="cursor-pointer rounded-lg border border-accent/40 bg-paper-2 px-3.5 py-1.5 text-[13px] font-medium text-accent hover:bg-accent-soft"
        >
          {allOpen ? "Thu gọn tất cả" : "Mở rộng tất cả"}
        </button>
      </div>

      <div className="panel overflow-hidden">
        {chapters.map((c) => {
          const cKey = `c${c.no}`;
          const cOpen = open.has(cKey);
          const done = c.skills.filter(lessonDone).length;
          const pct = c.skills.length ? Math.round((100 * done) / c.skills.length) : 0;
          return (
            <section key={c.no} className="border-b border-line last:border-b-0">
              <button
                type="button"
                aria-expanded={cOpen}
                onClick={() => toggle(cKey)}
                className="flex w-full cursor-pointer items-center gap-4 px-5 py-3.5 text-left hover:bg-paper"
              >
                <span className="w-7 font-serif text-[1.35rem] leading-none text-accent/40 italic">
                  {String(c.no).padStart(2, "0")}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-serif text-[1.15rem] leading-snug font-medium">{c.title}</span>
                  <span className="font-mono text-[10.5px] text-ink-3">
                    {c.skills.length} bài · {done} xong
                    {c.test?.passed ? " · đã đạt kiểm tra" : ""}
                  </span>
                </span>
                <span className="hidden w-28 items-center gap-2 sm:flex">
                  <span className="h-1 flex-1 overflow-hidden rounded-full bg-accent/15">
                    <span className="block h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
                  </span>
                  <span className="w-8 text-right font-mono text-[10px] text-ink-2">{pct}%</span>
                </span>
                <span className="text-ink-3">
                  <Chevron open={cOpen} />
                </span>
              </button>
              {cOpen
                ? c.skills.map((s) => {
                    const sKey = `s${s.skill.id}`;
                    const sOpen = open.has(sKey);
                    const ss = stepsOf(s);
                    const missing = missingPrereqs(s);
                    return (
                      <div key={s.skill.id} className="border-t border-line-soft">
                        <button
                          type="button"
                          aria-expanded={sOpen}
                          onClick={() => toggle(sKey)}
                          className={`flex w-full cursor-pointer items-center gap-3 py-2.5 pr-5 pl-16 text-left hover:bg-paper ${
                            sOpen ? "bg-paper" : ""
                          }`}
                        >
                          <LevelIcon level={s.level} />
                          <span className="min-w-0 flex-1">
                            <span className="text-[14.5px] font-medium">{s.skill.name}</span>
                            {missing.length > 0 ? (
                              <span className="ml-2 font-mono text-[10.5px] text-gold">
                                nên học trước: {missing.map((m) => m.short).join(", ")}
                              </span>
                            ) : null}
                          </span>
                          <span className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
                            {ss.map((st) => (
                              <StepDot key={st.key} status={st.status} />
                            ))}
                          </span>
                          <span className="text-ink-3">
                            <Chevron open={sOpen} />
                          </span>
                        </button>
                        {sOpen
                          ? ss.map((st) => (
                              <Link
                                key={st.key}
                                to={learnPath(s.skill, st.key)}
                                className="flex items-center gap-3 border-t border-line-soft py-2.5 pr-5 pl-[100px] text-[14px] text-ink-2 hover:bg-accent-soft hover:text-accent-deep"
                              >
                                <span className="text-ink-3">
                                  <StepIcon k={st.key} />
                                </span>
                                <span className="flex-1">{st.label}</span>
                                <span className="font-mono text-[10px] text-ink-3">{st.meta}</span>
                                <StepDot status={st.status} />
                              </Link>
                            ))
                          : null}
                      </div>
                    );
                  })
                : null}
              {cOpen ? <UnitTestRow chapter={c} subjectId={sid} /> : null}
            </section>
          );
        })}
      </div>
      </div>
      <CourseAside subjectId={sid} chapters={chapters} />
      </div>
    </div>
  );
}
