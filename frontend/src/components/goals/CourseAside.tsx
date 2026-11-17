import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { getAnalyticsSummary, getPlan } from "../../api/goals";
import { queryKeys } from "../../api/queryKeys";
import type { ChapterView } from "../../lib/course";
import { fmt1 } from "../../lib/goals";
import { PlanBadge } from "./GoalStrip";

function dmy(iso: string): string {
  return iso.split("-").reverse().join("/");
}

/** Cột phải của trang khóa: mục tiêu tuần, ngày quan trọng, kiểm tra chương. */
export function CourseAside({
  subjectId,
  chapters,
}: {
  subjectId: number;
  chapters: ChapterView[];
}) {
  const planQuery = useQuery({
    queryKey: queryKeys.plan(subjectId),
    queryFn: () => getPlan(subjectId),
    enabled: subjectId > 0,
  });
  const summaryQuery = useQuery({
    queryKey: queryKeys.analytics(subjectId),
    queryFn: () => getAnalyticsSummary(subjectId),
    enabled: subjectId > 0,
  });
  const plan = planQuery.data;
  const week = summaryQuery.data?.this_week;
  const weekTarget = plan?.daily_minutes ? plan.daily_minutes * 7 : null;
  const weekPct =
    weekTarget && week ? Math.min(100, Math.round((100 * week.minutes) / weekTarget)) : 0;
  const tests = chapters.filter((c) => c.unitId !== null);
  const passed = tests.filter((c) => c.test?.passed).length;

  return (
    <aside className="flex flex-col gap-5">
      <section className="panel p-5">
        <div className="mb-3 flex items-center justify-between gap-2">
          <h3 className="font-serif text-[1.05rem] font-semibold">Mục tiêu tuần</h3>
          {plan && plan.status !== "no_goal" ? <PlanBadge plan={plan} /> : null}
        </div>
        {plan && plan.status !== "no_goal" && weekTarget ? (
          <>
            <div className="flex items-baseline gap-1 font-mono text-[1.6rem] leading-none">
              {week?.minutes ?? 0}
              <span className="text-[13px] text-ink-2">/ {weekTarget} phút</span>
            </div>
            <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-accent/15">
              <div className="h-full rounded-full bg-accent" style={{ width: `${weekPct}%` }} />
            </div>
            <dl className="mt-4 space-y-2 text-[13px]">
              <div className="flex justify-between">
                <dt className="text-ink-3">Ngày có học</dt>
                <dd className="font-mono">{week?.active_days ?? 0}/7</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-ink-3">Dự đoán hiện tại</dt>
                <dd className="font-mono">
                  {fmt1(plan.current_percent)}% / {plan.target_percent}%
                </dd>
              </div>
            </dl>
          </>
        ) : (
          <p className="text-[13px] text-ink-2">
            Đặt mục tiêu để hệ thống chia việc mỗi ngày.
          </p>
        )}
        <Link
          to="/bat-dau"
          className="mt-4 inline-block font-mono text-[11px] text-accent hover:underline"
        >
          {plan && plan.status !== "no_goal" ? "Sửa mục tiêu" : "Đặt mục tiêu"}
        </Link>
      </section>

      <section className="panel p-5">
        <h3 className="mb-3 font-serif text-[1.05rem] font-semibold">Ngày quan trọng</h3>
        {plan?.exam_date ? (
          <div className="flex items-start gap-3">
            <span className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-accent-soft font-mono text-[11px] text-accent">
              {plan.exam_date.slice(8, 10)}
            </span>
            <div>
              <div className="text-[14px] font-medium">Ngày thi · {dmy(plan.exam_date)}</div>
              <div className="font-mono text-[11px] text-ink-3">
                còn {Math.max(0, plan.days_left ?? 0)} ngày
              </div>
            </div>
          </div>
        ) : (
          <p className="text-[13px] text-ink-3">Chưa có ngày thi.</p>
        )}
      </section>

      <section className="panel p-5">
        <h3 className="mb-3 font-serif text-[1.05rem] font-semibold">Kiểm tra chương</h3>
        <div className="mb-3 font-mono text-[12px] text-ink-2">
          Đã đạt {passed}/{tests.length}
        </div>
        <div className="flex gap-1.5">
          {tests.map((c) => (
            <span
              key={c.no}
              title={c.title}
              className={`h-1.5 flex-1 rounded-full ${
                c.test?.passed ? "bg-sage" : c.test ? "bg-gold-bright" : "bg-line"
              }`}
            />
          ))}
        </div>
        <Link
          to={`/courses/${subjectId}/kiem-tra`}
          className="mt-4 inline-block font-mono text-[11px] text-accent hover:underline"
        >
          Làm kiểm tra
        </Link>
      </section>
    </aside>
  );
}
