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
import type {
  AnalyticsSummaryOut,
  PlanOut,
  PracticeSessionCreateIn,
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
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
import { buildChapters, type SkillView } from "../lib/course";
import { behaviorNotes, fmt1 } from "../lib/goals";
import { learnPath } from "../lib/learn";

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
  skillById,
  busy,
  onRun,
  onExtra,
}: {
  today: TodayOut | null;
  plan: PlanOut | undefined;
  skillById: Map<number, SkillView>;
  busy: boolean;
  onRun: (t: TodayTaskOut) => void;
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
    <section className="panel p-6">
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
        <span className="text-[13px] text-ink-2">Cách bạn học 7 ngày qua</span>
        <div className="mt-2 grid grid-cols-3 gap-3">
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
          ].map(([v, l]) => (
            <div key={l}>
              <div className="font-serif text-[1.25rem] leading-none">{v}</div>
              <div className="mt-1 font-mono text-[10px] text-ink-3">{l}</div>
            </div>
          ))}
        </div>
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
        className="mt-4 inline-flex items-center gap-1.5 font-mono text-[11px] text-accent-deep hover:underline"
      >
        Xem tiến độ chi tiết <ArrowNE />
      </Link>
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

      <div className="mt-6 grid gap-6 lg:grid-cols-[1.35fr_1fr]">
        <TodayPanel
          today={today}
          plan={planQuery.data}
          skillById={skillById}
          busy={busy}
          onRun={runTask}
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
    </div>
  );
}
