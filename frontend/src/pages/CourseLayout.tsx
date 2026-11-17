import { useQuery } from "@tanstack/react-query";
import { Link, Navigate, NavLink, Outlet } from "react-router-dom";
import { getSubjects } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getPlan } from "../api/goals";
import { queryKeys } from "../api/queryKeys";
import { PlanBadge } from "../components/goals/GoalStrip";
import { Alert } from "../components/ui/Alert";
import { ArrowRight, primaryBtn } from "../components/ui/concept";
import { fmt1 } from "../lib/goals";
import {
  COURSE_TABS,
  courseTabPath,
  learnPath,
  lessonDone,
  nextStepRef,
  type CourseTab,
} from "../lib/learn";
import { useCourse, useCourseId } from "../lib/useCourse";

const tabClass = ({ isActive }: { isActive: boolean }) =>
  `relative whitespace-nowrap pb-3 font-mono text-[11.5px] font-medium tracking-[0.12em] uppercase transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent ${
    isActive ? "text-ink after:scale-x-100" : "text-ink-2 hover:text-ink after:scale-x-0"
  }`;

/** Khung chung của một khóa: tên khóa, tiến độ, Học tiếp và 5 tab. */
export function CourseLayout() {
  const subjectId = useCourseId();
  const { subject, chapters, steps, failedError, pending } = useCourse(subjectId);
  const planQuery = useQuery({
    queryKey: queryKeys.plan(subjectId),
    queryFn: () => getPlan(subjectId),
    enabled: subjectId > 0,
  });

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
  if (!subject) return <Navigate to="/courses" replace />;

  const all = chapters.flatMap((c) => c.skills);
  const doneSteps = steps.filter((r) => r.step.status === 2).length;
  const percent = steps.length ? Math.round((100 * doneSteps) / steps.length) : 0;
  const current = nextStepRef(steps);
  const allDone = steps.length > 0 && doneSteps === steps.length;
  const plan = planQuery.data;
  const passedUnits = chapters.filter((c) => c.test?.passed).length;
  const totalUnits = chapters.filter((c) => c.unitId !== null).length;

  return (
    <div className="pt-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Link
          to="/courses"
          className="font-mono text-[11px] tracking-[0.12em] text-accent-deep uppercase hover:underline"
        >
          ← Khóa học
        </Link>
        {plan ? (
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="font-mono text-[11px] text-ink-2">
              Dự đoán BKT:{" "}
              <b className="font-semibold text-ink">{fmt1(plan.current_percent)}%</b>
              {plan.target_percent ? ` / mục tiêu ${plan.target_percent}%` : ""}
            </span>
            <PlanBadge plan={plan} />
          </div>
        ) : null}
      </div>
      <header className="mt-3 flex flex-wrap items-end justify-between gap-5">
        <div className="min-w-0">
          <h1 className="font-serif text-[2.2rem] leading-[1.08] font-medium tracking-tight sm:text-[2.6rem]">
            {subject.name}
          </h1>
          <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex w-56 items-center gap-2.5">
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-accent/15">
                <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
              </div>
              <span className="font-mono text-[11px] text-ink-2">{percent}%</span>
            </div>
            <span className="font-mono text-[11px] text-ink-3">
              Hoàn thành · {all.filter(lessonDone).length}/{all.length} bài
            </span>
            {totalUnits > 0 ? (
              <span className="font-mono text-[11px] text-ink-3">
                · KT chương {passedUnits}/{totalUnits} đạt
              </span>
            ) : null}
          </div>
        </div>
        {current ? (
          <Link to={learnPath(current.view.skill, current.step.key)} className={primaryBtn}>
            {allDone ? "Ôn lại" : doneSteps > 0 ? "Học tiếp" : "Bắt đầu học"}
            <span className="font-normal opacity-80">
              · {current.step.label} {current.view.short}
            </span>
            <ArrowRight />
          </Link>
        ) : null}
      </header>

      <nav
        aria-label="Mục của khóa học"
        className="mt-7 flex gap-7 overflow-x-auto border-b border-line"
      >
        {COURSE_TABS.map((t) => (
          <NavLink key={t.key} to={courseTabPath(subject.id, t.key)} end={t.key === ""} className={tabClass}>
            {t.label}
          </NavLink>
        ))}
      </nav>

      <div className="pt-7">
        <Outlet />
      </div>
    </div>
  );
}

/** Đường dẫn cũ (/practice, /tests, /mastery) chuyển vào tab tương ứng của khóa đầu tiên. */
export function FirstCourseRedirect({ tab }: { tab: CourseTab }) {
  const subjectsQuery = useQuery({ queryKey: queryKeys.subjects, queryFn: getSubjects });
  if (subjectsQuery.isPending) return null;
  const first = subjectsQuery.data?.[0];
  return <Navigate to={first ? courseTabPath(first.id, tab) : "/courses"} replace />;
}
