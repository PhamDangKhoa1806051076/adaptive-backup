import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Link, useNavigate } from "react-router-dom";
import { getSkills, getSubjects, getUnits } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import {
  getAnalyticsSummary,
  getGoalState,
  getPlan,
  getToday,
} from "../api/goals";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import {
  acceptRecommendation,
  getRecommendations,
} from "../api/recommendations";
import type { ReactNode } from "react";
import type {
  AnalyticsSummaryOut,
  PlanOut,
  PracticeSessionCreateIn,
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
  RecommendationOut,
  TodayOut,
  TodayTaskOut,
} from "../api/types";
import { useAuth } from "../auth/useAuth";
import { GoalStrip, PlanBadge } from "../components/goals/GoalStrip";
import { PathLegend, PathMap } from "../components/home/PathMap";
import { Alert } from "../components/ui/Alert";
import {
  ArrowNE,
  ArrowRight,
  Check,
  primaryBtn,
} from "../components/ui/concept";
import {
  activityStats,
  buildChapters,
  DAILY_QUESTION_GOAL,
  dayKey,
  MODE_LABELS,
  type ChapterView,
  type DayStat,
  type SkillView,
} from "../lib/course";
import { behaviorNotes, fmt1 } from "../lib/goals";
import { flattenSteps, learnPath, lessonDone } from "../lib/learn";

const SESSION_SIZE = 10;

// ---------- tiện ích ----------

function givenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 2
    ? parts.slice(1).join(" ")
    : (parts[parts.length - 1] ?? fullName);
}

function greeting(now: Date): string {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", {
      hour: "numeric",
      hour12: false,
      timeZone: "Asia/Ho_Chi_Minh",
    }).format(now)
  );
  if (h < 11) return "Chào buổi sáng";
  if (h < 14) return "Chào buổi trưa";
  if (h < 18) return "Chào buổi chiều";
  return "Chào buổi tối";
}

function todayLabel(now: Date): string {
  return new Intl.DateTimeFormat("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(now);
}

// Nhãn gấp cho việc cần làm trước
const URGENT_TAGS: Record<string, string> = {
  REVIEW_DUE: "ĐẾN HẠN",
  REVIEW_FIRST: "ÔN TRƯỚC",
  STUCK: "XEM LẠI",
  RUSHING: "CHẬM LẠI",
  EXAM_SOON: "SẮP THI",
};

const REC_REASON_LABELS: Record<string, { label: string; tone: "urgent" | "normal" }> = {
  RESUME: { label: "ĐANG DỞ", tone: "urgent" },
  STUCK: { label: "CẦN XEM LẠI", tone: "urgent" },
  RUSHING: { label: "LÀM QUÁ NHANH", tone: "urgent" },
  REVIEW_FIRST: { label: "ƯU TIÊN ÔN", tone: "urgent" },
  REVIEW_DUE: { label: "ĐẾN HẠN ÔN", tone: "urgent" },
  CONTINUE: { label: "ĐANG HỌC", tone: "normal" },
  NEW_LESSON: { label: "BÀI MỚI", tone: "normal" },
  WEAKEST: { label: "BÀI YẾU NHẤT", tone: "normal" },
  EARLY_REVIEW: { label: "ÔN SỚM", tone: "normal" },
};

/** Vì sao hệ thống đưa việc này vào hôm nay, một câu ngắn. */
function taskReason(
  t: TodayTaskOut,
  today: TodayOut,
  skill: SkillView | undefined
): string {
  const p = skill ? `${Math.round(skill.pMastery * 100)}%` : null;
  switch (t.reason) {
    case "RESUME":
      return `Còn ${t.size ?? 0} câu chưa làm`;
    case "RUSHING":
      return "Bạn trả lời quá nhanh ở bài này, đọc lại trước khi luyện";
    case "STUCK":
      return "Luyện nhiều mà năng lực chưa lên";
    case "REVIEW_DUE":
      return "Đến hạn ôn để không quên";
    case "REVIEW_FIRST":
      return "Nhiều bài quá hạn ôn, ôn trước bài mới";
    case "CONTINUE":
      return p ? `Đang học, năng lực ${p}` : "Đang học dở";
    case "NEW_LESSON":
      return "Bài kế tiếp trên lộ trình, chưa học";
    case "WEAKEST":
      return p ? `Bài yếu nhất đã mở, năng lực ${p}` : "Bài yếu nhất đã mở";
    case "EARLY_REVIEW":
      return "Đã vững hết, ôn sớm bài thấp nhất";
    case "UNIT_READY":
      return "Các bài trong chương đã khá, kiểm tra để lên mức Vững";
    case "EXAM_SOON":
      return `Còn ${today.days_left ?? 0} ngày đến ngày thi`;
    case "WEEKLY_MOCK":
      return "Đo lại điểm dự đoán mỗi tuần";
    case "GOAL_GAP":
      return p
        ? `Bù cho đủ ${today.budget_minutes} phút/ngày, năng lực ${p}`
        : `Bù cho đủ ${today.budget_minutes} phút/ngày`;
    default:
      return "";
  }
}

// ---------- các khối ----------

function TodayPanel({
  today,
  plan,
  recs,
  skillById,
  busy,
  onRun,
  onRunRec,
  onExtra,
}: {
  today: TodayOut | null;
  plan: PlanOut | undefined;
  recs: RecommendationOut[];
  skillById: Map<number, SkillView>;
  busy: boolean;
  onRun: (t: TodayTaskOut) => void;
  onRunRec: (r: RecommendationOut) => void;
  onExtra: () => void;
}) {
  const skillOf = (t: TodayTaskOut) =>
    t.skill_id !== null ? skillById.get(t.skill_id) : undefined;
  const title = (t: TodayTaskOut): string => {
    const name = skillOf(t)?.short ?? t.skill_name ?? "";
    switch (t.kind) {
      case "resume":
        return "Làm tiếp phiên đang dở";
      case "lesson":
        return `Lý thuyết · ${name}`;
      case "review":
        return `Ôn tập · ${name} · ${t.size ?? 5} câu`;
      case "unit_test":
        return `Kiểm tra chương · ${t.unit_title ?? ""}`;
      case "mock":
        return `Thi thử · ${t.size ?? 20} câu`;
      default:
        return `Luyện · ${name} · ${t.size ?? SESSION_SIZE} câu`;
    }
  };

  const tasks = today?.tasks ?? [];
  const next = tasks.find((t) => !t.done) ?? null;
  const doneCount = tasks.filter((t) => t.done).length;
  const planned = today?.planned_minutes ?? 0;
  const donePct = planned
    ? Math.min(100, Math.round((100 * (today?.done_minutes ?? 0)) / planned))
    : 0;
  const sortedRecs = [...recs].sort((a, b) => a.rank - b.rank);

  return (
    <section className="panel flex flex-col p-6">
      <div className="flex items-baseline justify-between gap-3">
        <span className="mono-label !text-[10px]">Việc hôm nay</span>
        <span className="font-mono text-[11px] text-ink-2">
          {doneCount}/{tasks.length} việc · {today?.done_minutes ?? 0}/{planned}{" "}
          phút
        </span>
      </div>
      <div
        className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-accent/15"
        role="progressbar"
        aria-valuenow={donePct}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label="Tiến độ việc hôm nay"
      >
        <div
          className="h-full rounded-full bg-accent transition-all"
          style={{ width: `${donePct}%` }}
        />
      </div>

      <div className="mt-5">
        {next && today ? (
          <button
            type="button"
            disabled={busy}
            onClick={() => onRun(next)}
            className={`${primaryBtn} w-full justify-between sm:w-auto`}
          >
            {busy ? "Đang tạo phiên…" : `Bắt đầu · ${title(next)}`}
            <ArrowRight />
          </button>
        ) : tasks.length > 0 ? (
          <div className="flex flex-wrap items-center gap-4">
            <span className="font-serif text-[1.15rem]">
              Đã xong việc hôm nay.
            </span>
            <button
              type="button"
              disabled={busy}
              onClick={onExtra}
              className="font-mono text-[11.5px] text-accent-deep hover:underline"
            >
              Luyện thêm 10 câu →
            </button>
          </div>
        ) : null}
      </div>

      <ul className="mt-4">
        {tasks.map((t) => {
          const tag = URGENT_TAGS[t.reason];
          return (
            <li key={t.key}>
              <button
                type="button"
                onClick={() => onRun(t)}
                disabled={busy}
                className="group flex w-full cursor-pointer items-center gap-3 border-b border-dashed border-line py-2.5 text-left"
              >
                {t.done ? (
                  <span className="grid h-4 w-4 flex-none place-items-center rounded bg-accent text-white">
                    <Check />
                  </span>
                ) : (
                  <span className="h-4 w-4 flex-none rounded border-[1.4px] border-ink-3 group-hover:border-accent" />
                )}
                <span className="min-w-0 flex-1">
                  <span
                    className={`block text-sm ${
                      t.done
                        ? "text-ink-2 line-through decoration-ink-3"
                        : "group-hover:text-accent-deep"
                    }`}
                  >
                    {title(t)}
                  </span>
                  {!t.done && today ? (
                    <span className="block truncate text-[12px] text-ink-3">
                      {taskReason(t, today, skillOf(t))}
                    </span>
                  ) : null}
                </span>
                {tag && !t.done ? (
                  <span className="rounded border border-gold/40 bg-gold-soft px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] whitespace-nowrap text-gold">
                    {tag}
                  </span>
                ) : null}
                <span className="w-8 flex-none text-right font-mono text-[10.5px] text-ink-3">
                  {t.minutes}&apos;
                </span>
              </button>
            </li>
          );
        })}
        {tasks.length === 0 ? (
          <li className="py-2 text-sm text-ink-3">
            {today ? "Không có việc nào." : "Đang tải…"}
          </li>
        ) : null}
      </ul>

      {sortedRecs.length > 0 ? (
        <div className="mt-4 rounded-xl border border-line bg-paper px-4 py-3">
          <div className="flex items-center justify-between gap-2">
            <span className="mono-label !text-[9.5px]">
              Gợi ý lộ trình thích ứng (BKT)
            </span>
            <span className="font-mono text-[10px] text-ink-3">
              {sortedRecs.length} lựa chọn
            </span>
          </div>
          <ul className="mt-2 divide-y divide-line-soft">
            {sortedRecs.map((rec) => {
              const badge = REC_REASON_LABELS[rec.reason_code] ?? {
                label: rec.reason_code,
                tone: "normal" as const,
              };
              const actionText =
                rec.action === "resume"
                  ? "Làm tiếp"
                  : rec.action === "lesson"
                    ? "Xem lý thuyết"
                    : rec.rank === 0
                      ? "Luyện thông minh"
                      : "Luyện bài này";
              return (
                <li
                  key={rec.id}
                  className="flex flex-wrap items-center justify-between gap-2.5 py-2 first:pt-1 last:pb-0"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-mono text-[9px] tracking-[0.08em] uppercase ${
                          badge.tone === "urgent"
                            ? "border-gold/40 bg-gold-soft text-gold"
                            : "border-accent/30 bg-accent-soft text-accent-deep"
                        }`}
                      >
                        {badge.label}
                      </span>
                      {rec.skill_name ? (
                        <span className="text-[13px] font-semibold text-ink">
                          {rec.skill_name}
                        </span>
                      ) : null}
                      {rec.p_mastery !== null ? (
                        <span className="font-mono text-[10.5px] text-ink-3">
                          · BKT {Math.round(rec.p_mastery * 100)}%
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-[12px] text-ink-2">{rec.message}</p>
                  </div>
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => onRunRec(rec)}
                    className="cursor-pointer rounded-full border border-accent/40 bg-paper-2 px-3 py-1 font-mono text-[10.5px] font-medium text-accent-deep transition hover:border-accent hover:bg-accent-soft disabled:opacity-50"
                  >
                    {actionText} →
                  </button>
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}

      <p className="mt-auto pt-4 font-mono text-[10.5px] leading-relaxed text-ink-3">
        {plan && plan.status !== "no_goal" ? (
          <>
            Dựng theo mục tiêu {plan.target_percent}% · {today?.budget_minutes}{" "}
            phút hôm nay
            {plan.days_left !== null
              ? ` · còn ${Math.max(0, plan.days_left)} ngày thi`
              : ""}
            {" · "}
            <Link to="/bat-dau" className="text-accent-deep hover:underline">
              Sửa mục tiêu
            </Link>
          </>
        ) : (
          <>
            Chưa có mục tiêu, tạm tính {today?.budget_minutes ?? 20} phút/ngày ·{" "}
            <Link to="/bat-dau" className="text-accent-deep hover:underline">
              Đặt mục tiêu
            </Link>
          </>
        )}
      </p>
    </section>
  );
}

function AboutYouPanel({
  sid,
  plan,
  summary,
  lastMock,
}: {
  sid: number;
  plan: PlanOut | undefined;
  summary: AnalyticsSummaryOut | undefined;
  lastMock: PracticeSessionSummaryOut | undefined;
}) {
  const week = summary?.this_week;
  const flags = summary?.flags;
  const notes = summary ? behaviorNotes(summary) : [];
  const pct =
    plan && plan.target_percent
      ? Math.min(
          100,
          Math.round((100 * plan.current_percent) / plan.target_percent)
        )
      : plan
        ? Math.round(plan.current_percent)
        : 0;
  return (
    <section className="panel flex flex-col p-6">
      <span className="mono-label !text-[10px]">Hệ thống ghi nhận về bạn</span>

      {/* Dự đoán năng lực */}
      <div className="mt-4">
        <div className="flex items-center justify-between gap-3">
          <span className="text-[13px] text-ink-2">Năng lực dự đoán</span>
          {plan ? <PlanBadge plan={plan} /> : null}
        </div>
        <div className="mt-1.5 flex items-baseline gap-1.5 font-serif text-[1.9rem] leading-none font-medium">
          {plan ? fmt1(plan.current_percent) : "–"}
          <span className="text-base text-ink-2">
            % đúng
            {plan?.target_percent ? ` / mục tiêu ${plan.target_percent}%` : ""}
          </span>
        </div>
        <div className="mt-2.5 h-1.5 overflow-hidden rounded-full bg-accent/15">
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${pct}%` }}
          />
        </div>
        {plan ? (
          <p className="mt-2.5 text-[12.5px] text-ink-2">
            Thi thử {plan.mock_size} câu bây giờ: khoảng{" "}
            <b className="font-semibold text-ink">
              {fmt1(plan.mock_expected_correct)} ± {fmt1(plan.mock_expected_sd)}
            </b>{" "}
            câu đúng
            {lastMock && lastMock.finished_at ? (
              <>
                {" · "}lần gần nhất {lastMock.correct}/{lastMock.total}
                {lastMock.predicted_correct != null
                  ? ` (dự đoán ${fmt1(lastMock.predicted_correct)})`
                  : ""}
              </>
            ) : null}
          </p>
        ) : null}
      </div>

      {/* Hành vi */}
      <div className="mt-5 border-t border-dashed border-line pt-4">
        <div className="flex items-center justify-between gap-2">
          <span className="text-[13px] text-ink-2">Cách bạn học 7 ngày qua</span>
          {week && week.recommendations_shown > 0 ? (
            <span className="font-mono text-[10px] text-ink-3">
              Theo gợi ý {week.recommendations_accepted}/{week.recommendations_shown}
            </span>
          ) : null}
        </div>
        <div className="mt-2 grid grid-cols-4 gap-3">
          {[
            [week ? `${week.minutes}` : "–", "phút"],
            [
              week?.accuracy != null
                ? `${Math.round(week.accuracy * 100)}%`
                : "–",
              "đúng",
            ],
            [
              week?.median_time_ms != null
                ? `${Math.round(week.median_time_ms / 1000)}s`
                : "–",
              "mỗi câu",
            ],
            [
              week?.rapid_guess_rate != null
                ? `${Math.round(week.rapid_guess_rate * 100)}%`
                : "0%",
              "đoán nhanh",
            ],
          ].map(([v, l]) => (
            <div key={l}>
              <div className="font-serif text-[1.25rem] leading-none">{v}</div>
              <div className="mt-1 font-mono text-[10px] text-ink-3">{l}</div>
            </div>
          ))}
        </div>

        {flags &&
        (flags.short_sessions ||
          flags.review_first ||
          flags.cramming ||
          flags.overdue_reviews > 0) ? (
          <div className="mt-3 flex flex-wrap gap-1.5">
            {flags.short_sessions ? (
              <span className="rounded border border-gold/40 bg-gold-soft px-2 py-0.5 font-mono text-[10px] text-gold">
                Phiên ngắn · 5 câu/lượt
              </span>
            ) : null}
            {flags.review_first ? (
              <span className="rounded border border-gold/40 bg-gold-soft px-2 py-0.5 font-mono text-[10px] text-gold">
                Ưu tiên ôn ({flags.overdue_reviews} bài quá hạn)
              </span>
            ) : flags.overdue_reviews > 0 ? (
              <span className="rounded border border-line bg-paper px-2 py-0.5 font-mono text-[10px] text-ink-2">
                {flags.overdue_reviews} bài quá hạn ôn
              </span>
            ) : null}
            {flags.cramming ? (
              <span className="rounded border border-gold/40 bg-gold-soft px-2 py-0.5 font-mono text-[10px] text-gold">
                Đang học dồn
              </span>
            ) : null}
          </div>
        ) : null}

        {flags && flags.rushing_skills.length > 0 ? (
          <div className="mt-3 rounded-lg border border-gold/30 bg-gold-soft/60 px-3 py-2">
            <div className="font-mono text-[10px] text-gold uppercase">
              Cần đọc lại lý thuyết (trả lời quá nhanh):
            </div>
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {flags.rushing_skills.map((r) => (
                <Link
                  key={r.skill_id}
                  to={learnPath({ id: r.skill_id, subject_id: sid }, "ly-thuyet")}
                  className="rounded-full border border-gold/40 bg-paper-2 px-2.5 py-0.5 text-[11.5px] font-medium text-ink hover:border-accent hover:text-accent-deep"
                >
                  {r.skill_name} →
                </Link>
              ))}
            </div>
          </div>
        ) : null}

        <ul className="mt-3 space-y-1.5">
          {notes.slice(0, 3).map((n) => (
            <li key={n} className="flex gap-2 text-[12.5px] leading-snug">
              <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-gold" />
              <span>{n}</span>
            </li>
          ))}
          {summary && notes.length === 0 ? (
            <li className="flex gap-2 text-[12.5px] text-ink-2">
              <span className="mt-1.5 h-1.5 w-1.5 flex-none rounded-full bg-sage" />
              Nhịp học ổn, chưa có gì cần lưu ý.
            </li>
          ) : null}
        </ul>
      </div>

      <Link
        to={`/courses/${sid}/tien-do`}
        className="mt-auto pt-4 inline-flex items-center gap-1.5 font-mono text-[11px] text-accent-deep hover:underline"
      >
        Xem tiến độ chi tiết <ArrowNE />
      </Link>
    </section>
  );
}

function shortDate(iso: string): string {
  const [, m, d] = dayKey(iso).split("-");
  return `${d}/${m}`;
}

function Stat({
  value,
  unit,
  label,
  sub,
}: {
  value: string;
  unit?: string;
  label: string;
  sub?: ReactNode;
}) {
  return (
    <div className="border-line py-4 pr-4 sm:border-l sm:px-5 sm:first:border-l-0 sm:first:pl-0">
      <div className="flex items-baseline gap-1 font-serif text-[1.9rem] leading-none font-medium tracking-tight">
        {value}
        {unit ? <span className="text-sm text-ink-2">{unit}</span> : null}
      </div>
      <div className="mono-label mt-2 !text-[10px]">{label}</div>
      {sub ? (
        <div className="mt-1 font-mono text-[10.5px] text-ink-3">{sub}</div>
      ) : null}
    </div>
  );
}

function CardHead({ title, side }: { title: string; side?: ReactNode }) {
  return (
    <div className="mb-3 flex items-baseline justify-between gap-3">
      <h3 className="text-[0.98rem] font-semibold">{title}</h3>
      {side}
    </div>
  );
}

function ChaptersCard({ sid, chapters }: { sid: number; chapters: ChapterView[] }) {
  return (
    <section className="panel p-6">
      <CardHead
        title="Chương học"
        side={
          <Link
            to={`/courses/${sid}`}
            className="font-mono text-[11px] text-accent-deep hover:underline"
          >
            Mục lục →
          </Link>
        }
      />
      <ul>
        {chapters.map((c) => {
          const done = c.skills.filter(lessonDone).length;
          const pct = c.skills.length ? Math.round((100 * done) / c.skills.length) : 0;
          const avg = c.skills.length
            ? Math.round(
                (100 * c.skills.reduce((a, s) => a + s.pMastery, 0)) / c.skills.length
              )
            : 0;
          const test = c.test;
          return (
            <li
              key={c.no}
              className="grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-3 border-b border-dashed border-line py-2.5 last:border-b-0"
            >
              <span className="font-mono text-[10.5px] text-ink-3">
                {String(c.no).padStart(2, "0")}
              </span>
              <div className="min-w-0">
                <div className="truncate text-[13.5px]">{c.title}</div>
                <div className="mt-1 flex items-center gap-2">
                  <div className="h-1 flex-1 overflow-hidden rounded-full bg-accent/15">
                    <div
                      className="h-full rounded-full bg-accent"
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                  <span className="font-mono text-[10px] text-ink-3">
                    {done}/{c.skills.length} bài · năng lực {avg}%
                  </span>
                </div>
              </div>
              <span
                className={`text-right font-mono text-[10px] ${
                  test?.passed ? "text-sage" : test ? "text-gold" : "text-ink-3"
                }`}
              >
                {test ? `KT ${Math.round(test.best_score)}%` : "Chưa KT"}
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function WeekCard({
  week,
  plan,
  summary,
}: {
  week: DayStat[];
  plan: PlanOut | undefined;
  summary: AnalyticsSummaryOut | undefined;
}) {
  // Phút học 7 ngày gần nhất từ báo cáo hành vi; vạch là số phút mục tiêu mỗi ngày
  const days = (summary?.daily ?? []).slice(-7);
  const goal = plan?.daily_minutes ?? null;
  const max = Math.max(goal ? goal * 1.2 : 10, ...days.map((d) => d.minutes));
  const h = 92;
  const total = days.reduce((a, d) => a + d.minutes, 0);
  const active = days.filter((d) => d.minutes > 0).length;
  const questions = week.reduce((a, d) => a + d.questions, 0);
  return (
    <section className="panel p-6">
      <CardHead
        title="7 ngày qua"
        side={
          <span className="font-mono text-[10.5px] text-ink-3">
            {total} phút · {questions} câu · {active}/7 ngày
          </span>
        }
      />
      <div className="relative mt-4 flex items-end gap-2" style={{ height: h }}>
        {goal ? (
          <div
            className="absolute inset-x-0 border-t border-dashed border-gold"
            style={{ bottom: (goal / max) * h }}
          >
            <span className="absolute -top-4 right-0 font-mono text-[9.5px] text-gold">
              mục tiêu {goal}&apos;
            </span>
          </div>
        ) : null}
        {days.map((d, i) => (
          <div
            key={d.day}
            title={`${d.minutes} phút`}
            className={`flex-1 rounded-sm ${
              d.minutes === 0
                ? "bg-line-soft"
                : i === days.length - 1
                  ? "bg-accent"
                  : "bg-accent/45"
            }`}
            style={{ height: Math.max(3, (d.minutes / max) * h) }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex gap-2 text-center font-mono text-[10px] text-ink-3">
        {week.map((d) => (
          <span key={d.key} className={`flex-1 ${d.isToday ? "font-semibold text-ink" : ""}`}>
            {d.isToday ? "Nay" : d.label}
          </span>
        ))}
      </div>
      <p className="mt-3 text-[12.5px] text-ink-2">
        {goal
          ? `Mục tiêu ${goal} phút/ngày · tuần này ${active} ngày có học`
          : `Mục tiêu ${DAILY_QUESTION_GOAL} câu/ngày`}
      </p>
    </section>
  );
}

function RecentCard({
  sid,
  sessions,
}: {
  sid: number;
  sessions: PracticeSessionSummaryOut[];
}) {
  const list = sessions.slice(0, 5);
  return (
    <section className="panel p-6">
      <CardHead
        title="Phiên gần đây"
        side={
          <Link
            to={`/courses/${sid}/luyen-tap`}
            className="font-mono text-[11px] text-accent-deep hover:underline"
          >
            Lịch sử →
          </Link>
        }
      />
      {list.length === 0 ? (
        <p className="py-2 text-sm text-ink-3">Chưa có phiên nào.</p>
      ) : (
        <ul>
          {list.map((s) => (
            <li key={s.id}>
              <Link
                to={`/practice/sessions/${s.id}`}
                className="flex items-center gap-3 border-b border-dashed border-line py-2.5 text-[13.5px] hover:text-accent-deep"
              >
                <span className="w-10 font-mono text-[10.5px] text-ink-3">
                  {shortDate(s.started_at)}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {MODE_LABELS[s.mode]}
                  {s.mode === "mock" && s.predicted_correct != null ? (
                    <span className="ml-1.5 font-mono text-[10px] text-ink-3">
                      dự đoán {fmt1(s.predicted_correct)}
                    </span>
                  ) : null}
                </span>
                {s.finished_at ? (
                  <span className="font-serif text-[1.05rem] leading-none">
                    {s.correct}
                    <span className="text-[0.75rem] text-ink-3">/{s.total}</span>
                  </span>
                ) : (
                  <span className="font-mono text-[10px] text-gold">
                    đang làm {s.submitted}/{s.total}
                  </span>
                )}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// ---------- trang ----------

export function Home() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const now = new Date();

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });
  const subject = subjectsQuery.data?.[0] ?? null;
  const sid = subject?.id ?? 0;
  const enabled = subject !== null;

  const skillsQuery = useQuery({
    queryKey: queryKeys.skills(sid),
    queryFn: () => getSkills(sid),
    enabled,
  });
  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(sid),
    queryFn: () => getMastery(sid),
    enabled,
  });
  const lessonsQuery = useQuery({
    queryKey: queryKeys.lessons(sid),
    queryFn: () => getSubjectLessons(sid),
    enabled,
  });
  const unitsQuery = useQuery({
    queryKey: queryKeys.units(sid),
    queryFn: () => getUnits(sid),
    enabled,
  });
  // Gợi ý vẫn được lấy để ghi nhật ký gợi ý (tỉ lệ làm theo gợi ý ở báo cáo tuần)
  const recsQuery = useQuery({
    queryKey: queryKeys.recommendations(sid),
    queryFn: () => getRecommendations(sid),
    enabled,
  });
  const todayQuery = useQuery({
    queryKey: queryKeys.today(sid),
    queryFn: () => getToday(sid),
    enabled,
  });
  const goalQuery = useQuery({
    queryKey: queryKeys.goal(sid),
    queryFn: () => getGoalState(sid),
    enabled,
  });
  const planQuery = useQuery({
    queryKey: queryKeys.plan(sid),
    queryFn: () => getPlan(sid),
    enabled,
  });
  const summaryQuery = useQuery({
    queryKey: queryKeys.analytics(sid),
    queryFn: () => getAnalyticsSummary(sid),
    enabled,
  });
  const sessionsParams = { subject_id: sid, limit: 100 };
  const sessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions(sessionsParams),
    queryFn: () => listSessions(sessionsParams),
    enabled,
  });

  const startMutation = useMutation<
    PracticeSessionStartOut,
    unknown,
    PracticeSessionCreateIn
  >({
    mutationFn: startSession,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      void queryClient.invalidateQueries({ queryKey: queryKeys.todayRoot });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });

  const queries = [subjectsQuery, skillsQuery, masteryQuery, lessonsQuery];
  const failed = queries.find((q) => q.isError && !q.data);
  if (failed) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được trang chủ">
          {extractApiErrorMessage(failed.error, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  const loading =
    subjectsQuery.isPending || (enabled && queries.some((q) => q.isPending));
  if (loading || !user) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  if (!subject) {
    return (
      <div className="py-12">
        <Alert variant="info">Chưa có khóa học nào.</Alert>
      </div>
    );
  }

  const chapters = buildChapters(
    skillsQuery.data ?? [],
    masteryQuery.data ?? [],
    lessonsQuery.data ?? [],
    unitsQuery.data ?? []
  );
  const allSkills = chapters.flatMap((c) => c.skills);
  const skillById = new Map(allSkills.map((s) => [s.skill.id, s]));
  const recs = recsQuery.data ?? [];
  const today = todayQuery.data ?? null;
  const busy = startMutation.isPending;
  const goalState = goalQuery.data;
  const onboarded = !!goalState?.goal && !!goalState.placement?.finished_at;
  const lastMock = (sessionsQuery.data ?? []).find(
    (s) => s.mode === "mock" && s.finished_at !== null
  );

  const startPractice = (payload: PracticeSessionCreateIn) => {
    if (busy) return;
    startMutation.mutate(payload);
  };

  // Ghi nhận đã làm theo gợi ý khi việc trùng với một gợi ý của lộ trình
  const acceptMatching = (t: TodayTaskOut) => {
    const rec = recs.find(
      (r) =>
        (t.kind === "resume" && r.session_id === t.session_id) ||
        (t.kind === "lesson" && r.lesson_id === t.lesson_id) ||
        ((t.kind === "practice" || t.kind === "review") &&
          r.action === "practice" &&
          r.skill_id === t.skill_id)
    );
    if (rec) void acceptRecommendation(rec.id).catch(() => {});
  };

  const runRec = (rec: RecommendationOut) => {
    void acceptRecommendation(rec.id).catch(() => {});
    if (rec.action === "resume" && rec.session_id !== null) {
      navigate(`/practice/sessions/${rec.session_id}`);
    } else if (rec.action === "lesson" && rec.lesson_id !== null) {
      const view = rec.skill_id !== null ? skillById.get(rec.skill_id) : undefined;
      navigate(
        view ? learnPath(view.skill, "ly-thuyet") : `/lessons/${rec.lesson_id}`
      );
    } else if (rec.rank === 0 && rec.action === "practice") {
      startPractice({
        subject_id: sid,
        mode: "adaptive",
        size: SESSION_SIZE,
      });
    } else if (rec.skill_id !== null) {
      startPractice({
        subject_id: sid,
        mode: "practice",
        skill_ids: [rec.skill_id],
        size: SESSION_SIZE,
      });
    }
  };

  const runTask = (t: TodayTaskOut) => {
    acceptMatching(t);
    if (t.kind === "resume" && t.session_id !== null) {
      navigate(`/practice/sessions/${t.session_id}`);
    } else if (t.kind === "lesson" && t.lesson_id !== null) {
      const view = t.skill_id !== null ? skillById.get(t.skill_id) : undefined;
      navigate(
        view ? learnPath(view.skill, "ly-thuyet") : `/lessons/${t.lesson_id}`
      );
    } else if (t.kind === "unit_test" && t.unit_id !== null) {
      startPractice({
        subject_id: sid,
        mode: "unit_test",
        unit_id: t.unit_id,
        size: t.size ?? 10,
      });
    } else if (t.kind === "mock") {
      startPractice({ subject_id: sid, mode: "mock", size: t.size ?? 20 });
    } else if (t.skill_id !== null) {
      startPractice({
        subject_id: sid,
        mode: "practice",
        skill_ids: [t.skill_id],
        size: t.size ?? SESSION_SIZE,
      });
    }
  };

  const completions = (lessonsQuery.data ?? [])
    .flatMap((l) => l.lessons)
    .map((l) => l.progress.completed_at)
    .filter((d): d is string => d !== null);
  const sessions = sessionsQuery.data ?? [];
  const stats = activityStats(sessions, completions, now);
  const courseSteps = flattenSteps(chapters);
  const coursePct = courseSteps.length
    ? Math.round(
        (100 * courseSteps.filter((r) => r.step.status === 2).length) /
          courseSteps.length
      )
    : 0;
  const plan = planQuery.data;
  const masteredCount = allSkills.filter((s) => s.level >= 3).length;

  const currentSkillId =
    recs.find((r) => r.skill_id !== null)?.skill_id ??
    today?.tasks.find((t) => !t.done && t.skill_id !== null)?.skill_id ??
    null;

  return (
    <div className="pb-10">
      <header className="flex flex-wrap items-end justify-between gap-4 pt-10">
        <div>
          <span className="kicker">Trang chủ · {todayLabel(now)}</span>
          <h1 className="mt-3 font-serif text-[2rem] leading-tight font-medium tracking-tight sm:text-[2.3rem]">
            {greeting(now)}, {givenName(user.full_name)}.
          </h1>
        </div>
        <Link
          to={`/courses/${sid}`}
          className="inline-flex items-center gap-1.5 font-mono text-[11.5px] tracking-wide text-accent-deep hover:underline"
        >
          Vào khóa học <ArrowNE />
        </Link>
      </header>

      {goalState && !onboarded ? <GoalStrip subjectId={sid} /> : null}

      <div className="mt-6 grid grid-cols-2 border-y border-line sm:grid-cols-5">
        <Stat value={String(stats.streak)} unit="ngày" label="Chuỗi học liên tục" />
        <Stat
          value={String(plan?.minutes_today ?? 0)}
          unit={plan?.daily_minutes ? `/${plan.daily_minutes} phút` : "phút"}
          label="Hôm nay"
          sub={`${stats.todayQuestions} câu`}
        />
        <Stat
          value={String(coursePct)}
          unit="%"
          label="Hoàn thành khóa"
          sub={`${allSkills.filter(lessonDone).length}/${allSkills.length} bài xong`}
        />
        <Stat
          value={String(masteredCount)}
          unit={`/${allSkills.length}`}
          label="Bài thành thạo"
          sub="mức Thành thạo hoặc Vững"
        />
        <Stat
          value={stats.accuracy === null ? "–" : String(Math.round(stats.accuracy * 100))}
          unit={stats.accuracy === null ? undefined : "%"}
          label="Tỉ lệ đúng"
          sub={`${stats.totalQuestions} câu đã làm`}
        />
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <TodayPanel
          today={today}
          plan={planQuery.data}
          recs={recs}
          skillById={skillById}
          busy={busy}
          onRun={runTask}
          onRunRec={runRec}
          onExtra={() =>
            startPractice({
              subject_id: sid,
              mode: "adaptive",
              size: SESSION_SIZE,
            })
          }
        />
        <AboutYouPanel
          sid={sid}
          plan={planQuery.data}
          summary={summaryQuery.data}
          lastMock={lastMock}
        />
      </div>
      {startMutation.isError ? (
        <p className="mt-3 text-sm text-rose-700">
          {extractApiErrorMessage(
            startMutation.error,
            "Không tạo được phiên luyện."
          )}
        </p>
      ) : null}

      <section className="panel mt-6 px-6 py-5">
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[0.98rem] font-semibold">
            Lộ trình · {subject.name}
            <span className="ml-2 font-mono text-[10.5px] font-normal text-ink-3">
              {allSkills.length} bài · {chapters.length} chương
            </span>
          </h2>
          <PathLegend />
        </div>
        <PathMap
          chapters={chapters}
          currentSkillId={currentSkillId}
          onFinalClick={() =>
            startPractice({
              subject_id: sid,
              mode: "practice",
              size: SESSION_SIZE,
            })
          }
        />
      </section>

      <div className="mt-6 grid gap-6 lg:grid-cols-3">
        <ChaptersCard sid={sid} chapters={chapters} />
        <WeekCard week={stats.week} plan={plan} summary={summaryQuery.data} />
        <RecentCard sid={sid} sessions={sessions} />
      </div>
    </div>
  );
}
