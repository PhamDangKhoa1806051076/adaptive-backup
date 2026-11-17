import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { getGoalState, getPlan } from "../../api/goals";
import { queryKeys } from "../../api/queryKeys";
import type { PlanOut } from "../../api/types";
import { fmt1, planLabel } from "../../lib/goals";
import { ArrowRight, primaryBtn } from "../ui/concept";

const TONE: Record<"ok" | "warn" | "muted", string> = {
  ok: "border-accent/40 bg-accent-soft text-accent-deep",
  warn: "border-gold/40 bg-gold-soft text-gold",
  muted: "border-line bg-paper text-ink-3",
};

export function PlanBadge({ plan }: { plan: PlanOut }) {
  const l = planLabel(plan);
  return (
    <span
      className={`rounded border px-2 py-0.5 font-mono text-[10px] tracking-[0.08em] uppercase ${TONE[l.tone]}`}
    >
      {l.text}
    </span>
  );
}

/** Thanh mục tiêu ở trang chủ; chưa có mục tiêu thì mời làm bước bắt đầu. */
export function GoalStrip({ subjectId }: { subjectId: number }) {
  const stateQuery = useQuery({
    queryKey: queryKeys.goal(subjectId),
    queryFn: () => getGoalState(subjectId),
    enabled: subjectId > 0,
  });
  const planQuery = useQuery({
    queryKey: queryKeys.plan(subjectId),
    queryFn: () => getPlan(subjectId),
    enabled: subjectId > 0,
  });
  const state = stateQuery.data;
  const plan = planQuery.data;
  if (!state || !plan) return null;

  if (!state.goal || !state.placement?.finished_at) {
    return (
      <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-accent/30 bg-accent-soft px-6 py-5">
        <div>
          <span className="kicker">Bắt đầu</span>
          <p className="mt-2 font-serif text-[1.3rem] leading-snug">
            {state.goal
              ? "Làm kiểm tra đầu vào để xếp năng lực ban đầu."
              : "Đặt mục tiêu và làm kiểm tra đầu vào."}
          </p>
        </div>
        <Link to="/bat-dau" className={primaryBtn}>
          {state.goal ? "Làm kiểm tra đầu vào" : "Bắt đầu"} <ArrowRight />
        </Link>
      </div>
    );
  }

  const pct = plan.target_percent
    ? Math.min(100, Math.round((100 * plan.current_percent) / plan.target_percent))
    : 0;
  const todayPct = plan.daily_minutes
    ? Math.min(100, Math.round((100 * plan.minutes_today) / plan.daily_minutes))
    : 0;
  return (
    <div className="panel mt-8 grid gap-6 px-6 py-5 sm:grid-cols-[1.3fr_1fr_1fr_auto] sm:items-center">
      <div>
        <div className="flex items-center gap-2.5">
          <span className="mono-label !text-[10px]">Mục tiêu</span>
          <PlanBadge plan={plan} />
        </div>
        <div className="mt-2 flex items-baseline gap-1.5 font-serif text-[1.9rem] leading-none font-medium">
          {fmt1(plan.current_percent)}
          <span className="text-base text-ink-2">/ {plan.target_percent}% đúng</span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-accent/15">
          <div className="h-full rounded-full bg-accent" style={{ width: `${pct}%` }} />
        </div>
      </div>
      <div>
        <div className="mono-label !text-[10px]">Hôm nay</div>
        <div className="mt-2 font-serif text-[1.5rem] leading-none">
          {plan.minutes_today}
          <span className="text-sm text-ink-2"> / {plan.daily_minutes} phút</span>
        </div>
        <div className="mt-2.5 h-1 overflow-hidden rounded-full bg-gold/15">
          <div className="h-full rounded-full bg-gold-bright" style={{ width: `${todayPct}%` }} />
        </div>
      </div>
      <div>
        <div className="mono-label !text-[10px]">
          {plan.days_left !== null ? `Còn ${Math.max(0, plan.days_left)} ngày` : "Cần luyện"}
        </div>
        <div className="mt-2 font-serif text-[1.5rem] leading-none">
          {plan.minutes_needed_per_day !== null
            ? `${plan.minutes_needed_per_day}`
            : `~${plan.questions_needed}`}
          <span className="text-sm text-ink-2">
            {plan.minutes_needed_per_day !== null ? " phút/ngày" : " câu"}
          </span>
        </div>
      </div>
      <Link
        to={`/courses/${subjectId}/tien-do`}
        className="font-mono text-[11px] text-accent-deep hover:underline"
      >
        Tiến độ →
      </Link>
    </div>
  );
}
