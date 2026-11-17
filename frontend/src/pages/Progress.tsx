import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { getAnalyticsSummary, getGoalState, getPlan } from "../api/goals";
import { queryKeys } from "../api/queryKeys";
import type { AnalyticsSummaryOut, PeriodMetricsOut, PlanOut } from "../api/types";
import { PlanBadge } from "../components/goals/GoalStrip";
import { Alert } from "../components/ui/Alert";
import { behaviorNotes, fmt1 } from "../lib/goals";
import { learnPath } from "../lib/learn";
import { useCourseId } from "../lib/useCourse";

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

/** Phút học 14 ngày gần nhất, có vạch mục tiêu phút/ngày. */
function MinutesChart({
  daily,
  goal,
}: {
  daily: AnalyticsSummaryOut["daily"];
  goal: number | null;
}) {
  const W = 560;
  const H = 170;
  const top = 18;
  const bottom = 26;
  const plotH = H - top - bottom;
  const max = Math.max(10, goal ?? 0, ...daily.map((d) => d.minutes)) * 1.15;
  const slot = W / daily.length;
  const barW = Math.min(26, slot * 0.6);
  const y = (v: number) => top + plotH * (1 - v / max);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label="Số phút học mỗi ngày trong 14 ngày gần nhất"
    >
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="var(--color-line)" />
      {goal ? (
        <>
          <line
            x1={0}
            x2={W}
            y1={y(goal)}
            y2={y(goal)}
            stroke="var(--color-gold-bright)"
            strokeDasharray="4 4"
          />
          <text x={W} y={y(goal) - 4} textAnchor="end" className="fill-gold font-mono text-[9px]">
            mục tiêu {goal}′
          </text>
        </>
      ) : null}
      {daily.map((d, i) => {
        const x = slot * i + (slot - barW) / 2;
        const h = Math.max(d.minutes > 0 ? 2 : 0, y(0) - y(d.minutes));
        const last = i === daily.length - 1;
        const [yy, mm, dd] = d.day.split("-").map(Number);
        const wd = new Date(Date.UTC(yy, mm - 1, dd)).getUTCDay();
        return (
          <g key={d.day}>
            <rect
              x={x}
              y={y(0) - h}
              width={barW}
              height={h}
              rx={3}
              fill={last ? "var(--color-accent)" : "var(--color-accent-soft)"}
              stroke="var(--color-accent)"
              strokeWidth={last ? 0 : 1}
            />
            {d.minutes > 0 ? (
              <text
                x={x + barW / 2}
                y={y(0) - h - 5}
                textAnchor="middle"
                className="fill-ink-2 font-mono text-[9px]"
              >
                {d.minutes}
              </text>
            ) : null}
            <text
              x={x + barW / 2}
              y={H - 8}
              textAnchor="middle"
              className="fill-ink-3 font-mono text-[9px]"
            >
              {last ? "Nay" : WEEKDAY[wd]}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

function pct(v: number | null): string {
  return v === null ? "–" : `${Math.round(v * 100)}%`;
}

const ROWS: {
  label: string;
  value: (m: PeriodMetricsOut) => string;
  num: (m: PeriodMetricsOut) => number | null;
  lowerIsBetter?: boolean;
}[] = [
  { label: "Phút học", value: (m) => `${m.minutes}`, num: (m) => m.minutes },
  { label: "Ngày có học", value: (m) => `${m.active_days}/7`, num: (m) => m.active_days },
  { label: "Số câu", value: (m) => `${m.questions}`, num: (m) => m.questions },
  { label: "Tỉ lệ đúng", value: (m) => pct(m.accuracy), num: (m) => m.accuracy },
  {
    label: "Thời gian mỗi câu",
    value: (m) =>
      m.median_time_ms === null ? "–" : `${Math.round(m.median_time_ms / 1000)} giây`,
    num: (m) => (m.median_time_ms === null ? null : Math.round(m.median_time_ms / 1000)),
  },
  {
    label: "Trả lời quá nhanh",
    value: (m) => pct(m.rapid_guess_rate),
    num: (m) => m.rapid_guess_rate,
    lowerIsBetter: true,
  },
  {
    label: "Phiên bỏ dở",
    value: (m) => `${m.abandoned_sessions}/${m.sessions}`,
    num: (m) => (m.sessions > 0 ? m.abandoned_sessions / m.sessions : null),
    lowerIsBetter: true,
  },
  {
    label: "Làm theo gợi ý",
    value: (m) => `${m.recommendations_accepted}/${m.recommendations_shown}`,
    num: (m) =>
      m.recommendations_shown > 0
        ? m.recommendations_accepted / m.recommendations_shown
        : null,
  },
];

function Delta({
  now,
  prev,
  lowerIsBetter = false,
}: {
  now: number | null;
  prev: number | null;
  lowerIsBetter?: boolean;
}) {
  if (now === null || prev === null || Math.abs(now - prev) < 1e-6) {
    return <span className="text-ink-3">·</span>;
  }
  const up = now > prev;
  const good = lowerIsBetter ? !up : up;
  return (
    <span className={good ? "text-sage font-semibold" : "text-gold font-semibold"}>
      {up ? "▲" : "▼"}
    </span>
  );
}

function GoalPanel({ plan }: { plan: PlanOut }) {
  if (plan.status === "no_goal") {
    return (
      <div className="panel p-6">
        <div className="mono-label mb-2 !text-[10px]">Mục tiêu</div>
        <p className="mb-4 text-ink-2">Chưa đặt mục tiêu.</p>
        <Link to="/bat-dau" className="font-mono text-[11.5px] text-accent-deep hover:underline">
          Đặt mục tiêu →
        </Link>
      </div>
    );
  }
  return (
    <div className="panel p-6">
      <div className="mb-4 flex items-center justify-between gap-3">
        <span className="mono-label !text-[10px]">Mục tiêu</span>
        <PlanBadge plan={plan} />
      </div>
      <dl className="space-y-3 text-sm">
        {[
          ["Mục tiêu", `${plan.target_percent}% đúng`],
          ["Dự đoán hiện tại", `${fmt1(plan.current_percent)}% đúng`],
          ["Ngày thi", plan.exam_date ? plan.exam_date.split("-").reverse().join("/") : "–"],
          ["Còn lại", plan.days_left !== null ? `${Math.max(0, plan.days_left)} ngày` : "–"],
          ["Cần luyện thêm", `khoảng ${plan.questions_needed} câu (${plan.minutes_needed} phút)`],
          [
            "Cần mỗi ngày",
            plan.minutes_needed_per_day !== null ? `${plan.minutes_needed_per_day} phút` : "–",
          ],
          ["Bạn chọn", `${plan.daily_minutes} phút/ngày`],
        ].map(([k, v]) => (
          <div key={k} className="flex justify-between gap-3 border-b border-line-soft pb-2">
            <dt className="text-ink-3">{k}</dt>
            <dd className="text-right font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      <Link to="/bat-dau" className="mt-4 inline-block font-mono text-[11px] text-accent-deep hover:underline">
        Sửa mục tiêu
      </Link>
    </div>
  );
}

/** Tab Tiến độ của khóa: mục tiêu, phút học theo ngày, báo cáo tuần, lưu ý hành vi. */
export function Progress() {
  const sid = useCourseId();
  const summaryQuery = useQuery({
    queryKey: queryKeys.analytics(sid),
    queryFn: () => getAnalyticsSummary(sid),
    enabled: sid > 0,
  });
  const planQuery = useQuery({
    queryKey: queryKeys.plan(sid),
    queryFn: () => getPlan(sid),
    enabled: sid > 0,
  });
  const goalQuery = useQuery({
    queryKey: queryKeys.goal(sid),
    queryFn: () => getGoalState(sid),
    enabled: sid > 0,
  });
  const failed = [summaryQuery, planQuery, goalQuery].find((q) => q.isError && !q.data);
  if (failed) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được tiến độ">
          {extractApiErrorMessage(failed.error, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  const s = summaryQuery.data;
  const plan = planQuery.data;
  if (!s || !plan) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  const notes = behaviorNotes(s);
  return (
    <div>
      <div className="grid grid-cols-2 border-y border-line sm:grid-cols-4">
        {[
          { v: `${s.this_week.minutes}`, u: "phút", l: "Tuần này" },
          { v: `${s.this_week.active_days}`, u: "/7", l: "Ngày có học" },
          { v: `${s.this_week.questions}`, u: "câu", l: "Đã làm" },
          {
            v: s.this_week.accuracy === null ? "–" : `${Math.round(s.this_week.accuracy * 100)}`,
            u: s.this_week.accuracy === null ? "" : "%",
            l: "Tỉ lệ đúng",
          },
        ].map((m) => (
          <div key={m.l} className="border-line px-6 py-5 first:pl-0 sm:border-l sm:first:border-l-0">
            <div className="flex items-baseline gap-1 font-serif text-[2.2rem] leading-none font-medium tracking-tight">
              {m.v}
              <span className="text-base text-ink-2">{m.u}</span>
            </div>
            <div className="mono-label mt-2">{m.l}</div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-8 pt-10 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-8">
          <section className="panel px-6 pt-5 pb-4">
            <h2 className="mb-3 font-serif text-[1.45rem] leading-tight font-medium">
              Phút học <em className="font-normal text-accent italic">14 ngày</em>
            </h2>
            <MinutesChart daily={s.daily} goal={plan.daily_minutes} />
          </section>

          <section className="panel overflow-hidden">
            <h2 className="px-6 pt-5 pb-3 font-serif text-[1.45rem] leading-tight font-medium">
              Báo cáo tuần
            </h2>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-t border-line-soft text-left">
                  {["", "Tuần này", "Tuần trước", ""].map((h, i) => (
                    <th key={i} className="mono-label px-6 py-2.5 !text-[10px] font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROWS.map((r) => (
                  <tr key={r.label} className="border-t border-line-soft">
                    <td className="px-6 py-2.5 text-ink-2">{r.label}</td>
                    <td className="px-6 py-2.5 font-mono text-[12px]">{r.value(s.this_week)}</td>
                    <td className="px-6 py-2.5 font-mono text-[12px] text-ink-3">
                      {r.value(s.last_week)}
                    </td>
                    <td className="px-6 py-2.5 text-right font-mono text-[11px]">
                      <Delta
                        now={r.num(s.this_week)}
                        prev={r.num(s.last_week)}
                        lowerIsBetter={r.lowerIsBetter}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </section>
        </div>

        <aside className="flex flex-col gap-5">
          <GoalPanel plan={plan} />
          <div className="panel p-6">
            <div className="mono-label mb-3 !text-[10px]">Lưu ý hành vi</div>
            {notes.length === 0 ? (
              <p className="text-sm text-ink-3">Nhịp học ổn định, không có lưu ý.</p>
            ) : (
              <ul className="space-y-2.5 text-sm">
                {notes.map((n) => (
                  <li key={n} className="border-l border-gold pl-3 text-ink-2">
                    {n}
                  </li>
                ))}
              </ul>
            )}
            {s.flags.rushing_skills.length > 0 ? (
              <div className="mt-3.5 border-t border-dashed border-line pt-3">
                <div className="font-mono text-[10px] text-gold uppercase">
                  Xem lại lý thuyết bài trả lời vội:
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {s.flags.rushing_skills.map((r) => (
                    <Link
                      key={r.skill_id}
                      to={learnPath({ id: r.skill_id, subject_id: sid }, "ly-thuyet")}
                      className="rounded-full border border-gold/40 bg-gold-soft px-2.5 py-0.5 text-[11.5px] font-medium text-ink hover:border-accent hover:text-accent-deep"
                    >
                      {r.skill_name} →
                    </Link>
                  ))}
                </div>
              </div>
            ) : null}
          </div>
          <div className="panel p-6">
            <div className="mono-label mb-2 !text-[10px]">Thi thử dự kiến</div>
            <div className="font-serif text-[1.9rem] leading-none">
              {fmt1(plan.mock_expected_correct)}
              <span className="text-base text-ink-2">
                {" "}
                ± {fmt1(plan.mock_expected_sd)} / {plan.mock_size} câu
              </span>
            </div>
            <Link
              to={`/courses/${sid}/kiem-tra`}
              className="mt-3 inline-block font-mono text-[11px] text-accent-deep hover:underline"
            >
              Thi thử →
            </Link>
          </div>
        </aside>
      </div>
    </div>
  );
}
