import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getSkills, getSubjects, getUnits } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getToday } from "../api/goals";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import {
  acceptRecommendation,
  getRecommendations,
} from "../api/recommendations";
import type {
  PracticeSessionCreateIn,
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
  RecommendationOut,
  TodayTaskOut,
} from "../api/types";
import { useAuth } from "../auth/useAuth";
import { GoalStrip } from "../components/goals/GoalStrip";
import { PathLegend, PathMap } from "../components/home/PathMap";
import { Alert } from "../components/ui/Alert";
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
import { flattenSteps, learnPath, lessonDone, stepsOf } from "../lib/learn";

const SESSION_SIZE = 10;

// ---------- biểu tượng ----------

function Icon({ d, size = 16 }: { d: ReactNode; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      {d}
    </svg>
  );
}
const ArrowRight = () => <Icon size={15} d={<path d="M5 12h14M13 6l6 6-6 6" />} />;
const ArrowNE = () => <Icon size={12} d={<path d="M7 17 17 7M8 7h9v9" />} />;
const Check = () => <Icon size={11} d={<path d="M20 6 9 17l-5-5" />} />;

// ---------- tiện ích ----------

function givenName(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  return parts.length > 2 ? parts.slice(1).join(" ") : parts[parts.length - 1] ?? fullName;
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

function shortDate(iso: string): string {
  const [, m, d] = dayKey(iso).split("-");
  return `${d}/${m}`;
}

interface TaskView {
  key: string;
  title: string;
  minutes: string;
  tag: string | null;
  urgent: boolean;
  done: boolean;
  onClick: () => void;
}

// Nhãn lý do của từng việc trong kế hoạch hôm nay; nhãn gấp tô màu vàng
const TODAY_TAGS: Record<string, [string, boolean]> = {
  RESUME: ["ĐANG DỞ", false],
  REVIEW_DUE: ["ĐẾN HẠN", true],
  REVIEW_FIRST: ["ÔN TRƯỚC", true],
  STUCK: ["XEM LẠI", true],
  RUSHING: ["CHẬM LẠI", true],
  EXAM_SOON: ["SẮP THI", true],
  UNIT_READY: ["ĐỦ ĐIỀU KIỆN", false],
  WEEKLY_MOCK: ["HẰNG TUẦN", false],
  NEW_LESSON: ["BÀI MỚI", false],
  CONTINUE: ["ĐANG HỌC", false],
  WEAKEST: ["YẾU NHẤT", false],
  EARLY_REVIEW: ["ÔN SỚM", false],
  GOAL_GAP: ["BÙ MỤC TIÊU", false],
};

// ---------- các khối ----------

function SectionHead({
  no,
  over,
  title,
  side,
}: {
  no: string;
  over: string;
  title: string;
  side?: ReactNode;
}) {
  return (
    <div className="mb-7 grid grid-cols-[auto_1fr_auto] items-end gap-5 border-b border-line pb-5">
      <span className="font-serif text-5xl leading-[0.8] font-normal text-accent/20 italic">
        {no}
      </span>
      <div>
        <span className="kicker">{over}</span>
        <h2 className="mt-2.5 font-serif text-[2rem] leading-tight font-medium tracking-tight">
          {title}
        </h2>
      </div>
      <div className="pb-1 text-right">{side}</div>
    </div>
  );
}

function Metric({
  icon,
  value,
  unit,
  label,
  sub,
}: {
  icon: ReactNode;
  value: string;
  unit?: string;
  label: string;
  sub?: string;
}) {
  return (
    <div className="border-line px-6 py-5 first:pl-0 sm:border-l sm:first:border-l-0">
      <div className="mb-2.5 text-accent">{icon}</div>
      <div className="flex items-baseline gap-1 font-serif text-[2.55rem] leading-none font-medium tracking-tight">
        {value}
        {unit ? (
          <span className="text-lg text-ink-2">{unit}</span>
        ) : null}
      </div>
      <div className="mono-label mt-2.5">{label}</div>
      {sub ? (
        <div className="mt-1 font-mono text-[11px] text-accent-deep">{sub}</div>
      ) : null}
    </div>
  );
}

function ChapterRow({
  chapter,
  isCurrent,
  onSkill,
}: {
  chapter: ChapterView;
  isCurrent: boolean;
  onSkill: (s: SkillView) => void;
}) {
  // Cùng cách tính với trang khóa: bài xong khi mọi mục (lý thuyết, bài tập) đã xong
  const next = chapter.skills.find((s) => !lessonDone(s)) ?? null;
  const nextStep = next ? stepsOf(next).find((st) => st.status !== 2) : undefined;
  const nextLabel = next ? `${nextStep?.label ?? "Học"} · ${next.short}` : "Đã xong cả chương";
  const doneCount = chapter.skills.filter(lessonDone).length;
  const chapterPercent = chapter.skills.length
    ? Math.round((100 * doneCount) / chapter.skills.length)
    : 0;
  return (
    <div className="grid grid-cols-[30px_minmax(0,1.3fr)_minmax(110px,150px)_minmax(0,1fr)] items-center gap-4 border-b border-line py-4 first:border-t sm:gap-5">
      <span className="font-mono text-[10.5px] text-ink-3">
        {String(chapter.no).padStart(2, "0")}
      </span>
      <div className="min-w-0">
        <div className="font-serif text-[1.2rem] leading-tight font-medium">
          {chapter.title}
        </div>
        <div className="mono-label mt-1 !text-[10px]">
          {chapter.skills.length} bài · {doneCount} xong
        </div>
      </div>
      <div className="flex items-center gap-2.5">
        <div className="h-1 flex-1 overflow-hidden rounded-full bg-accent/15">
          <div
            className="h-full rounded-full bg-accent"
            style={{ width: `${chapterPercent}%` }}
          />
        </div>
        <span className="w-9 text-right font-mono text-[10.5px] text-ink-2">
          {chapterPercent}%
        </span>
      </div>
      {next ? (
        <button
          type="button"
          onClick={() => onSkill(next)}
          className={`flex cursor-pointer items-baseline gap-2 text-left text-[13px] hover:text-accent-deep ${
            isCurrent ? "font-semibold text-ink" : "text-ink-2"
          }`}
        >
          <span className="text-[10px] text-accent">▸</span>
          {nextLabel}
        </button>
      ) : (
        <span className="text-[13px] text-emerald-700">✓ {nextLabel}</span>
      )}
    </div>
  );
}

function WeekChart({ week }: { week: DayStat[] }) {
  const max = Math.max(DAILY_QUESTION_GOAL * 1.25, ...week.map((d) => d.questions));
  const h = 76;
  const goalY = (DAILY_QUESTION_GOAL / max) * h;
  return (
    <div>
      <div className="relative mt-2.5 flex h-[76px] items-end gap-2">
        <div
          className="absolute inset-x-0 border-t border-dashed border-gold"
          style={{ bottom: goalY }}
          title={`Mục tiêu ${DAILY_QUESTION_GOAL} câu/ngày`}
        />
        {week.map((d) => (
          <div
            key={d.key}
            title={`${d.questions} câu`}
            className={`flex-1 rounded-sm ${
              d.questions === 0
                ? "bg-line-soft"
                : d.isToday
                  ? "bg-accent"
                  : "bg-accent/40"
            }`}
            style={{ height: Math.max(2, (d.questions / max) * h) }}
          />
        ))}
      </div>
      <div className="mt-1.5 flex gap-2 text-center font-mono text-[10px] text-ink-3">
        {week.map((d) => (
          <span
            key={d.key}
            className={`flex-1 ${d.isToday ? "font-semibold text-ink" : ""}`}
          >
            {d.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function RecentSessions({ sessions }: { sessions: PracticeSessionSummaryOut[] }) {
  if (sessions.length === 0) {
    return <p className="py-2 text-sm text-ink-3">Chưa có phiên luyện nào.</p>;
  }
  return (
    <div>
      {sessions.map((s) => (
        <Link
          key={s.id}
          to={`/practice/sessions/${s.id}`}
          className="flex items-center gap-3 border-b border-line-soft py-2.5 text-sm last:border-b-0 hover:text-accent-deep"
        >
          <span className="w-11 font-mono text-[10.5px] text-ink-3">
            {shortDate(s.started_at)}
          </span>
          <span className="min-w-0 flex-1 truncate">
            {MODE_LABELS[s.mode]}
          </span>
          {s.finished_at ? (
            <span className="font-serif text-lg leading-none">
              {s.correct}
              <span className="text-[0.8rem] text-ink-3">/{s.total}</span>
            </span>
          ) : (
            <span className="font-mono text-[10px] tracking-[0.1em] text-gold uppercase">
              đang làm {s.submitted}/{s.total}
            </span>
          )}
        </Link>
      ))}
    </div>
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

  const queries = [
    subjectsQuery,
    skillsQuery,
    masteryQuery,
    lessonsQuery,
    recsQuery,
    sessionsQuery,
  ];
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
    subjectsQuery.isPending ||
    (enabled && queries.some((q) => q.isPending));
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
  const sessions = sessionsQuery.data ?? [];
  const completions = (lessonsQuery.data ?? [])
    .flatMap((l) => l.lessons)
    .map((l) => l.progress.completed_at)
    .filter((d): d is string => d !== null);
  const stats = activityStats(sessions, completions, now);
  const recs = [...(recsQuery.data ?? [])].sort((a, b) => a.rank - b.rank);
  const main = recs[0] ?? null;
  const skillById = new Map(allSkills.map((s) => [s.skill.id, s]));
  // Một con số tiến độ duy nhất, giống trang khóa: mục đã học / tổng số mục
  const courseSteps = flattenSteps(chapters);
  const doneSteps = courseSteps.filter((r) => r.step.status === 2).length;
  const percent = courseSteps.length
    ? Math.round((100 * doneSteps) / courseSteps.length)
    : 0;
  const lessonsDoneCount = allSkills.filter(lessonDone).length;
  const busy = startMutation.isPending;

  const startPractice = (payload: PracticeSessionCreateIn) => {
    if (busy) return;
    startMutation.mutate(payload);
  };

  const recSkill = (rec: RecommendationOut) =>
    rec.skill_id !== null ? skillById.get(rec.skill_id) : undefined;

  const runRecommendation = (rec: RecommendationOut) => {
    if (rec.action === "resume" && rec.session_id !== null) {
      void acceptRecommendation(rec.id).catch(() => {});
      navigate(`/practice/sessions/${rec.session_id}`);
      return;
    }
    if (rec.action === "lesson" && rec.lesson_id !== null) {
      void acceptRecommendation(rec.id).catch(() => {});
      const view = recSkill(rec);
      navigate(view ? learnPath(view.skill, "ly-thuyet") : `/lessons/${rec.lesson_id}`);
      return;
    }
    void acceptRecommendation(rec.id).catch(() => {});
    startPractice(
      rec.rank === 0
        ? { subject_id: sid, mode: "adaptive", size: SESSION_SIZE }
        : {
            subject_id: sid,
            mode: "practice",
            skill_ids: rec.skill_id !== null ? [rec.skill_id] : undefined,
            size: SESSION_SIZE,
          }
    );
  };

  const openSkill = (s: SkillView) => {
    const ss = stepsOf(s);
    navigate(learnPath(s.skill, (ss.find((st) => st.status !== 2) ?? ss[0]).key));
  };

  const recTitle = (rec: RecommendationOut): string => {
    const name = recSkill(rec)?.short ?? rec.skill_name ?? "";
    if (rec.action === "resume") return "Làm tiếp phiên đang dở";
    if (rec.action === "lesson") return `Lý thuyết · ${name}`;
    if (rec.reason_code === "REVIEW_DUE" || rec.reason_code === "EARLY_REVIEW")
      return `Ôn tập · ${name}`;
    return rec.rank === 0 ? "Luyện thông minh · 10 câu" : `Luyện · ${name}`;
  };
  const today = todayQuery.data ?? null;
  const taskTitle = (t: TodayTaskOut): string => {
    const name =
      (t.skill_id !== null ? skillById.get(t.skill_id)?.short : undefined) ??
      t.skill_name ??
      "";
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
  const runTask = (t: TodayTaskOut) => {
    if (t.kind === "resume" && t.session_id !== null) {
      navigate(`/practice/sessions/${t.session_id}`);
    } else if (t.kind === "lesson" && t.lesson_id !== null) {
      const view = t.skill_id !== null ? skillById.get(t.skill_id) : undefined;
      navigate(view ? learnPath(view.skill, "ly-thuyet") : `/lessons/${t.lesson_id}`);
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
  const tasks: TaskView[] = (today?.tasks ?? []).map((t) => {
    const [tag, urgent] = TODAY_TAGS[t.reason] ?? [null, false];
    return {
      key: t.key,
      title: taskTitle(t),
      minutes: `${t.minutes}'`,
      tag,
      urgent,
      done: t.done,
      onClick: () => runTask(t),
    };
  });
  const tasksDone = tasks.filter((t) => t.done).length;
  const planned = today?.planned_minutes ?? 0;
  const donePct = planned
    ? Math.min(100, Math.round((100 * (today?.done_minutes ?? 0)) / planned))
    : 0;

  const mainSkill = main ? recSkill(main) : undefined;
  const headlineFocus =
    main?.action === "resume"
      ? "phiên luyện đang dở"
      : mainSkill
        ? mainSkill.short.toLowerCase()
        : "chương 1";
  const currentSkillId = main?.skill_id ?? null;
  const currentChapterNo =
    chapters.find((c) => c.skills.some((s) => s.skill.id === currentSkillId))
      ?.no ?? null;

  return (
    <div>
      {/* ---------- Mở đầu ---------- */}
      <header className="pt-12">
        <div className="grid items-end gap-12 lg:grid-cols-[1.5fr_0.85fr]">
          <div>
            <span className="kicker">Trang chủ · {todayLabel(now)}</span>
            <h1 className="mt-5 mb-7 font-serif text-[2.6rem] leading-[1.08] font-medium tracking-tight sm:text-5xl">
              {greeting(now)},{" "}
              <em className="font-normal italic">{givenName(user.full_name)}</em>.
              <br />
              Hôm nay:{" "}
              <em className="font-normal text-accent italic">{headlineFocus}</em>.
            </h1>
            <div className="flex flex-wrap items-center gap-5">
              {main ? (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => runRecommendation(main)}
                  className="inline-flex cursor-pointer items-center gap-2.5 rounded-xl bg-accent px-5 py-3 text-[14px] font-semibold text-white transition hover:-translate-y-px hover:bg-accent-deep disabled:opacity-60"
                >
                  {busy ? "Đang tạo phiên…" : `Gợi ý hôm nay · ${recTitle(main)}`}
                  <ArrowRight />
                </button>
              ) : null}
              <Link
                to={`/courses/${sid}`}
                className="inline-flex items-center gap-1.5 font-mono text-[11.5px] tracking-wide text-accent-deep hover:underline"
              >
                Xem khóa học <ArrowNE />
              </Link>
            </div>
            {startMutation.isError ? (
              <p className="mt-3 text-sm text-rose-700">
                {extractApiErrorMessage(
                  startMutation.error,
                  "Không tạo được phiên luyện."
                )}
              </p>
            ) : null}
          </div>

          <div className="lg:border-l lg:border-line lg:pl-7">
            <span className="kicker">Việc hôm nay</span>
            <h3 className="mt-3 mb-1 flex items-baseline justify-between font-serif text-[1.35rem] font-medium">
              {tasks.length} việc · {planned} phút
              <small className="font-mono text-[11px] font-normal tracking-wide text-ink-2">
                {tasksDone}/{tasks.length} xong
              </small>
            </h3>
            <div
              className="mb-1 h-1 overflow-hidden rounded-full bg-line"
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
            {today?.plan_status === "behind" ? (
              <p className="mb-1 font-mono text-[10.5px] text-gold">
                Đang thiếu so với mục tiêu · hôm nay {today.budget_minutes} phút
              </p>
            ) : null}
            {tasks.map((t) => (
              <button
                key={t.key}
                type="button"
                onClick={t.onClick}
                disabled={busy}
                className="group flex w-full cursor-pointer items-center gap-3 border-b border-dashed border-line py-2.5 text-left text-sm"
              >
                {t.done ? (
                  <span className="grid h-4 w-4 flex-none place-items-center rounded bg-accent text-white">
                    <Check />
                  </span>
                ) : (
                  <span className="h-4 w-4 flex-none rounded border-[1.4px] border-ink-3 group-hover:border-accent" />
                )}
                <span
                  className={
                    t.done
                      ? "text-ink-2 line-through decoration-ink-3"
                      : "group-hover:text-accent-deep"
                  }
                >
                  {t.title}
                </span>
                {t.tag && !t.done ? (
                  <span
                    className={
                      t.urgent
                        ? "rounded border border-gold/40 bg-gold-soft px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] whitespace-nowrap text-gold"
                        : "rounded border border-line px-1.5 py-0.5 font-mono text-[9px] tracking-[0.1em] whitespace-nowrap text-ink-3"
                    }
                  >
                    {t.tag}
                  </span>
                ) : null}
                <span className="ml-auto font-mono text-[10.5px] text-ink-3">
                  {t.minutes}
                </span>
              </button>
            ))}
            {tasks.length === 0 ? (
              <p className="py-2 text-sm text-ink-3">
                {todayQuery.isPending ? "Đang tải…" : "Không có việc nào."}
              </p>
            ) : null}
          </div>
        </div>

        {/* ---------- Bốn con số ---------- */}
        <div className="mt-12 grid grid-cols-2 border-y border-line sm:grid-cols-4">
          <Metric
            icon={
              <Icon
                size={15}
                d={
                  <path d="M12 3c1 3.5 5 5.5 5 10a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5.3 1.6 1.2 2.6 2.2 2.8C11 9 11 6 12 3z" />
                }
              />
            }
            value={String(stats.streak)}
            unit="ngày"
            label="Chuỗi học liên tục"
          />
          <Metric
            icon={
              <Icon
                size={15}
                d={
                  <>
                    <circle cx="12" cy="12" r="9" />
                    <path d="M12 7v5l3 2" />
                  </>
                }
              />
            }
            value={String(stats.todayQuestions)}
            unit={`/${DAILY_QUESTION_GOAL} câu`}
            label="Hôm nay"
          />
          <Metric
            icon={
              <Icon
                size={15}
                d={
                  <>
                    <circle cx="12" cy="12" r="9" />
                    <circle cx="12" cy="12" r="5" />
                    <circle cx="12" cy="12" r="1" />
                  </>
                }
              />
            }
            value={String(percent)}
            unit="%"
            label="Hoàn thành khóa"
            sub={`${lessonsDoneCount}/${allSkills.length} bài xong`}
          />
          <Metric
            icon={
              <Icon size={15} d={<path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />} />
            }
            value={
              stats.accuracy === null
                ? "—"
                : String(Math.round(stats.accuracy * 100))
            }
            unit={stats.accuracy === null ? undefined : "%"}
            label="Tỉ lệ trả lời đúng"
            sub={`${stats.totalQuestions} câu đã làm`}
          />
        </div>
      </header>

      <GoalStrip subjectId={sid} />

      {/* ---------- 01 Lộ trình ---------- */}
      <section className="pt-14">
        <SectionHead
          no="01"
          over="Lộ trình"
          title={subject.name}
          side={
            <span className="font-mono text-[10.5px] leading-relaxed tracking-[0.06em] text-ink-3 uppercase">
              {allSkills.length} bài · {chapters.length} chương
            </span>
          }
        />
        <div className="panel px-6 py-5">
          <div className="mb-2 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[0.98rem] font-semibold">
              {allSkills.length} bài → tổng hợp
            </h3>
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
        </div>
      </section>

      {/* ---------- 02 Chương ---------- */}
      <section className="pt-14">
        <SectionHead
          no="02"
          over="Học tập"
          title="Chương học"
          side={
            <Link
              to={`/courses/${sid}`}
              className="inline-flex items-center gap-1.5 font-mono text-[11.5px] tracking-wide text-accent-deep hover:underline"
            >
              Mở khóa học <ArrowNE />
            </Link>
          }
        />
        <div className="grid items-start gap-7 lg:grid-cols-[1fr_360px]">
          <div>
            {chapters.map((c) => (
              <ChapterRow
                key={c.no}
                chapter={c}
                isCurrent={c.no === currentChapterNo}
                onSkill={openSkill}
              />
            ))}
          </div>
          <div className="flex flex-col gap-5">
            <div className="panel px-6 py-5">
              <div className="mb-1 flex items-center justify-between">
                <h3 className="text-[0.98rem] font-semibold">Tuần này</h3>
                <span className="font-mono text-[10.5px] text-ink-3">
                  {stats.week.reduce((a, d) => a + d.questions, 0)} câu · 7
                  ngày
                </span>
              </div>
              <WeekChart week={stats.week} />
            </div>
            <div className="panel px-6 py-5">
              <div className="mb-1 flex items-center justify-between">
                <h3 className="text-[0.98rem] font-semibold">Phiên gần đây</h3>
                <Link
                  to="/practice"
                  className="font-mono text-[10.5px] text-accent-deep hover:underline"
                >
                  Luyện tập ↗
                </Link>
              </div>
              <RecentSessions sessions={sessions.slice(0, 5)} />
            </div>
          </div>
        </div>
      </section>
    </div>
  );
}
