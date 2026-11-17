import { useQuery } from "@tanstack/react-query";
import {
  Activity,
  ArrowRight,
  Award,
  BarChart3,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  Clock,
  GraduationCap,
  PlayCircle,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { Link } from "react-router-dom";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { listSessions } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type { PracticeMode, SkillMasteryOut } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { LessonStatusBadge } from "../components/lessons/LessonStatusBadge";
import { NextStepPanel } from "../components/path/NextStepPanel";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { useSubject } from "../context/useSubject";
import {
  formatDateTimeHCM,
  formatDurationMMSS,
  toPercentage,
} from "../lib/format";

const SESSION_MODE_BADGES: Record<
  PracticeMode,
  { label: string; badgeClass: string }
> = {
  adaptive: {
    label: "Luyện thông minh",
    badgeClass:
      "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-500/20",
  },
  practice: {
    label: "Theo kỹ năng",
    badgeClass:
      "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
  },
};

function RadialMasteryGauge({ percent }: { percent: number }) {
  const radius = 38;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.max(0, Math.min(100, percent));
  const strokeDashoffset = circumference - (clamped / 100) * circumference;

  return (
    <div className="relative flex h-24 w-24 shrink-0 items-center justify-center">
      <svg className="h-24 w-24 -rotate-90" viewBox="0 0 96 96" aria-hidden="true">
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="transparent"
          stroke="rgba(255,255,255,0.18)"
          strokeWidth="8"
        />
        <circle
          cx="48"
          cy="48"
          r={radius}
          fill="transparent"
          stroke="#ffffff"
          strokeWidth="8"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="transition-all duration-500"
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center text-white">
        <span className="font-mono text-xl font-extrabold tabular-nums">
          {`${clamped}%`}
        </span>
        <span className="text-[10px] font-semibold uppercase tracking-wider text-indigo-100">
          BKT
        </span>
      </div>
    </div>
  );
}

function SkillSnapshotRow({ item }: { item: SkillMasteryOut }) {
  const pct = toPercentage(item.p_mastery);
  const barColor =
    item.status === "mastered"
      ? "bg-emerald-500"
      : item.status === "learning"
        ? "bg-indigo-600"
        : "bg-slate-300";

  return (
    <div className="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/60 px-3.5 py-2.5 transition-colors hover:border-slate-200 hover:bg-white">
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <p className="truncate text-xs font-bold text-slate-800 sm:text-sm">
            {item.skill_name}
          </p>
          <span className="font-mono text-xs font-bold tabular-nums text-slate-900">
            {`${pct}%`}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
          <div
            className={`h-full rounded-full transition-all duration-300 ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <Link
        to={`/practice?skill=${item.skill_id}`}
        className="shrink-0 rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-semibold text-indigo-600 transition-colors hover:border-indigo-200 hover:bg-indigo-50"
      >
        Luyện
      </Link>
    </div>
  );
}

export function Home() {
  const { user } = useAuth();
  const {
    subjects,
    selectedSubject,
    effectiveSubjectId,
    setSelectedSubjectId,
  } = useSubject();

  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getMastery(effectiveSubjectId)
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const lessonsQuery = useQuery({
    queryKey: queryKeys.lessons(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getSubjectLessons(effectiveSubjectId)
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const activeSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "active",
      limit: 1,
    }),
    queryFn: () =>
      effectiveSubjectId !== null
        ? listSessions({
            subject_id: effectiveSubjectId,
            status: "active",
            limit: 1,
          })
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const finishedSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "finished",
      limit: 5,
    }),
    queryFn: () =>
      effectiveSubjectId !== null
        ? listSessions({
            subject_id: effectiveSubjectId,
            status: "finished",
            limit: 5,
          })
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const masteryItems = masteryQuery.data ?? [];
  const totalSkills =
    masteryItems.length || selectedSubject?.skill_count || 0;
  const masteredCount = masteryItems.filter(
    (item) => item.status === "mastered"
  ).length;
  const learningCount = masteryItems.filter(
    (item) => item.status === "learning"
  ).length;
  const notStartedCount = masteryItems.filter(
    (item) => item.status === "not_started"
  ).length;

  const avgMasteryPercent =
    masteryItems.length > 0
      ? toPercentage(
          masteryItems.reduce((sum, item) => sum + item.p_mastery, 0) /
            masteryItems.length
        )
      : 0;
  const avgPredictedPercent =
    masteryItems.length > 0
      ? toPercentage(
          masteryItems.reduce((sum, item) => sum + item.predicted_correct, 0) /
            masteryItems.length
        )
      : 0;
  const totalAttempts = masteryItems.reduce(
    (sum, item) => sum + item.attempts_count,
    0
  );

  const skillLessonGroups = lessonsQuery.data ?? [];
  const allLessons = skillLessonGroups.flatMap((group) =>
    group.lessons.map((lesson) => ({
      ...lesson,
      skillName: group.skill.name,
    }))
  );
  const completedLessonsCount = allLessons.filter(
    (lesson) => lesson.progress.status === "completed"
  ).length;
  const inProgressLessonsCount = allLessons.filter(
    (lesson) => lesson.progress.status === "in_progress"
  ).length;
  const lessonCompletionPercent =
    allLessons.length > 0
      ? Math.round((completedLessonsCount / allLessons.length) * 100)
      : 0;

  const activeSession = activeSessionsQuery.data?.[0] ?? null;
  const finishedSessions = finishedSessionsQuery.data ?? [];

  const recentTotalQuestions = finishedSessions.reduce(
    (sum, s) => sum + s.total,
    0
  );
  const recentTotalCorrect = finishedSessions.reduce(
    (sum, s) => sum + s.correct,
    0
  );
  const recentAccuracyPercent =
    recentTotalQuestions > 0
      ? Math.round((recentTotalCorrect / recentTotalQuestions) * 100)
      : 0;

  // Priority skills: learning or weakest first
  const prioritySkills = [...masteryItems]
    .sort((a, b) => {
      const aPriority = a.status === "learning" ? 0 : a.status === "not_started" ? 1 : 2;
      const bPriority = b.status === "learning" ? 0 : b.status === "not_started" ? 1 : 2;
      if (aPriority !== bPriority) {
        return aPriority - bPriority;
      }
      return a.p_mastery - b.p_mastery;
    })
    .slice(0, 5);

  const upcomingLessons = [
    ...allLessons.filter((l) => l.progress.status === "in_progress"),
    ...allLessons.filter((l) => l.progress.status === "not_started"),
    ...allLessons.filter((l) => l.progress.status === "completed"),
  ].slice(0, 4);

  return (
    <div className="space-y-6">
      {/* Hero Banner */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-slate-900 via-indigo-950 to-violet-950 p-6 text-white shadow-lg shadow-indigo-950/15 sm:p-8">
        <div
          className="pointer-events-none absolute -right-16 -top-16 h-64 w-64 rounded-full bg-indigo-500/20 blur-3xl"
          aria-hidden="true"
        />
        <div
          className="pointer-events-none absolute -bottom-20 left-1/3 h-64 w-64 rounded-full bg-violet-500/15 blur-3xl"
          aria-hidden="true"
        />

        <div className="relative z-10 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
          <div className="max-w-2xl space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-indigo-200 backdrop-blur-xs ring-1 ring-inset ring-white/15">
                <BrainCircuit className="h-3.5 w-3.5" aria-hidden="true" />
                Bảng điều khiển Học tập Thích ứng
              </span>
              {selectedSubject ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-500/25 px-3 py-1 text-xs font-bold text-white ring-1 ring-inset ring-indigo-400/30">
                  <GraduationCap className="h-3.5 w-3.5" aria-hidden="true" />
                  {selectedSubject.name}
                </span>
              ) : null}
            </div>

            <h1 className="text-2xl font-extrabold tracking-tight text-white sm:text-3xl">
              {user
                ? `Xin chào, ${user.full_name}!`
                : "Tổng quan tiến độ học tập"}
            </h1>

            <p className="text-sm leading-relaxed text-indigo-100/85 sm:text-base">
              {selectedSubject?.description ??
                "Theo dõi chỉ số năng lực Bayesian Knowledge Tracing (BKT), tiến độ bài giảng và thực hiện các đề xuất luyện tập cá nhân hóa."}
            </p>

            {subjects.length > 1 ? (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <span className="text-xs font-semibold text-indigo-200/80">
                  Môn học:
                </span>
                {subjects.map((subject) => {
                  const isSelected = subject.id === effectiveSubjectId;
                  return (
                    <button
                      key={subject.id}
                      type="button"
                      onClick={() => setSelectedSubjectId(subject.id)}
                      className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-all cursor-pointer ${
                        isSelected
                          ? "bg-white text-indigo-950 shadow-sm"
                          : "bg-white/10 text-indigo-100 hover:bg-white/20"
                      }`}
                    >
                      {subject.name}
                    </button>
                  );
                })}
              </div>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-5 rounded-2xl border border-white/15 bg-white/10 p-4 backdrop-blur-md sm:px-6">
            <RadialMasteryGauge percent={avgMasteryPercent} />
            <div className="space-y-2">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
                  Năng lực môn học
                </p>
                <p className="text-lg font-extrabold text-white">
                  {masteredCount > 0
                    ? `Đã làm chủ ${masteredCount}/${totalSkills} kỹ năng`
                    : "Bắt đầu tích lũy năng lực"}
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                {activeSession ? (
                  <LinkButton
                    to={`/practice/sessions/${activeSession.id}`}
                    size="sm"
                    className="bg-amber-400 text-slate-950 hover:bg-amber-300"
                  >
                    <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    <span>{`Làm tiếp (${activeSession.submitted}/${activeSession.total})`}</span>
                  </LinkButton>
                ) : (
                  <LinkButton
                    to="/practice"
                    size="sm"
                    className="bg-white text-indigo-950 hover:bg-indigo-50"
                  >
                    <Sparkles className="h-4 w-4 text-indigo-600" aria-hidden="true" />
                    <span>Vào luyện tập</span>
                  </LinkButton>
                )}
                <LinkButton
                  to="/courses"
                  size="sm"
                  variant="ghost"
                  className="border border-white/20 text-white hover:bg-white/15 hover:text-white"
                >
                  <BookOpen className="h-4 w-4" aria-hidden="true" />
                  <span>Bài giảng</span>
                </LinkButton>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 4 KPI Stat Cards */}
      <section
        aria-label="Chỉ số tổng quan"
        className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4"
      >
        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Năng lực BKT TB
              </p>
              <p className="mt-2 font-mono text-3xl font-extrabold tabular-nums text-slate-900">
                {`${avgMasteryPercent}%`}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/15">
              <TrendingUp className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">Xác suất đúng câu tiếp:</span>
            <span className="font-mono font-bold text-indigo-700 tabular-nums">
              {`${avgPredictedPercent}%`}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Kỹ năng thành thạo
              </p>
              <p className="mt-2 font-mono text-3xl font-extrabold tabular-nums text-slate-900">
                {`${masteredCount}/${totalSkills}`}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/15">
              <Award className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3 text-xs">
            <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-0.5 font-semibold text-amber-700">
              {`${learningCount} đang học`}
            </span>
            <span className="inline-flex items-center gap-1 rounded-md bg-slate-100 px-2 py-0.5 font-semibold text-slate-600">
              {`${notStartedCount} chưa học`}
            </span>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Tiến độ bài giảng
              </p>
              <p className="mt-2 font-mono text-3xl font-extrabold tabular-nums text-slate-900">
                {`${completedLessonsCount}/${allLessons.length}`}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-teal-50 text-teal-600 ring-1 ring-teal-500/15">
              <BookOpen className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-4 space-y-1.5 border-t border-slate-100 pt-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-500">
                {inProgressLessonsCount > 0
                  ? `${inProgressLessonsCount} bài đang học dở`
                  : "Hoàn thành khóa học"}
              </span>
              <span className="font-mono font-bold text-teal-700 tabular-nums">
                {`${lessonCompletionPercent}%`}
              </span>
            </div>
            <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-teal-500 transition-all duration-300"
                style={{ width: `${lessonCompletionPercent}%` }}
              />
            </div>
          </div>
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-white p-5 shadow-2xs">
          <div className="flex items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Hiệu suất luyện tập
              </p>
              <p className="mt-2 font-mono text-3xl font-extrabold tabular-nums text-slate-900">
                {finishedSessions.length > 0 ? `${recentAccuracyPercent}%` : "—"}
              </p>
            </div>
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-violet-50 text-violet-600 ring-1 ring-violet-500/15">
              <Activity className="h-5 w-5" aria-hidden="true" />
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between border-t border-slate-100 pt-3 text-xs">
            <span className="text-slate-500">Tổng lượt trả lời:</span>
            <span className="font-mono font-bold text-slate-800 tabular-nums">
              {`${totalAttempts} câu`}
            </span>
          </div>
        </div>
      </section>

      {/* Main 12-Col Bento Grid: AI Recommendations + Skill Mastery Snapshot */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <NextStepPanel />
        </div>

        <div className="lg:col-span-5">
          <Card
            className="h-full"
            icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
            title="Phân bổ năng lực kỹ năng"
            description="Trạng thái thành thạo & kỹ năng cần ưu tiên"
            headerAction={
              <LinkButton to="/mastery" variant="outline" size="sm">
                <span>Chi tiết</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </LinkButton>
            }
          >
            {masteryItems.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-sm text-slate-500">
                Chưa có dữ liệu kỹ năng cho môn học này.
              </div>
            ) : (
              <div className="space-y-5">
                {/* Stacked Distribution Bar */}
                <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50/70 p-4">
                  <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                    <span>Tỷ lệ làm chủ môn học</span>
                    <span className="font-mono tabular-nums">
                      {`${masteredCount}/${masteryItems.length} kỹ năng`}
                    </span>
                  </div>
                  <div className="flex h-3 w-full overflow-hidden rounded-full bg-slate-200/80 p-0.5 gap-0.5">
                    {masteredCount > 0 ? (
                      <div
                        className="h-full rounded-l-full bg-emerald-500 transition-all"
                        style={{
                          width: `${(masteredCount / masteryItems.length) * 100}%`,
                        }}
                        title={`Thành thạo: ${masteredCount}`}
                      />
                    ) : null}
                    {learningCount > 0 ? (
                      <div
                        className="h-full bg-indigo-500 transition-all"
                        style={{
                          width: `${(learningCount / masteryItems.length) * 100}%`,
                        }}
                        title={`Đang học: ${learningCount}`}
                      />
                    ) : null}
                    {notStartedCount > 0 ? (
                      <div
                        className="h-full rounded-r-full bg-slate-300 transition-all"
                        style={{
                          width: `${(notStartedCount / masteryItems.length) * 100}%`,
                        }}
                        title={`Chưa học: ${notStartedCount}`}
                      />
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] font-medium text-slate-600">
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                      {`Thành thạo (${masteredCount})`}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-indigo-500" />
                      {`Đang học (${learningCount})`}
                    </span>
                    <span className="inline-flex items-center gap-1.5">
                      <span className="h-2.5 w-2.5 rounded-full bg-slate-300" />
                      {`Chưa học (${notStartedCount})`}
                    </span>
                  </div>
                </div>

                <div className="space-y-2.5">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Kỹ năng trọng tâm
                  </p>
                  <div className="space-y-2">
                    {prioritySkills.map((item) => (
                      <SkillSnapshotRow key={item.skill_id} item={item} />
                    ))}
                  </div>
                </div>
              </div>
            )}
          </Card>
        </div>
      </div>

      {/* Bottom 2-Column Section: Upcoming Lessons + Recent Practice Sessions */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
          title="Bài giảng trong lộ trình"
          description="Tiếp tục các bài học lý thuyết và video hướng dẫn"
          headerAction={
            <LinkButton to="/courses" variant="outline" size="sm">
              <span>Tất cả bài giảng</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </LinkButton>
          }
        >
          {upcomingLessons.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center text-sm text-slate-500">
              Chưa có bài giảng nào cho môn học này.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingLessons.map((lesson) => {
                const actionLabel =
                  lesson.progress.status === "completed"
                    ? "Xem lại"
                    : lesson.progress.status === "in_progress"
                      ? "Tiếp tục"
                      : "Vào học";

                return (
                  <li
                    key={lesson.id}
                    className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-md bg-indigo-50 px-2 py-0.5 text-[11px] font-bold text-indigo-700">
                          {lesson.skillName}
                        </span>
                        <LessonStatusBadge status={lesson.progress.status} />
                        {lesson.has_video && lesson.duration_sec !== null ? (
                          <span className="inline-flex items-center gap-1 text-xs text-slate-500 tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatDurationMMSS(lesson.duration_sec)}
                          </span>
                        ) : null}
                      </div>
                      <Link
                        to={`/lessons/${lesson.id}`}
                        className="block truncate text-sm font-bold text-slate-900 hover:text-indigo-600"
                      >
                        {`Bài ${lesson.position}: ${lesson.title}`}
                      </Link>
                    </div>
                    <LinkButton
                      to={`/lessons/${lesson.id}`}
                      variant={
                        lesson.progress.status === "in_progress"
                          ? "primary"
                          : "outline"
                      }
                      size="sm"
                      className="shrink-0 self-start sm:self-center"
                    >
                      {actionLabel}
                    </LinkButton>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          icon={<Target className="h-5 w-5" aria-hidden="true" />}
          title="Lịch sử luyện tập gần đây"
          description="Kết quả 5 phiên luyện tập hoàn thành gần nhất"
          headerAction={
            <LinkButton to="/practice" variant="outline" size="sm">
              <span>Phòng luyện tập</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </LinkButton>
          }
        >
          {finishedSessions.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-slate-200 bg-slate-50/50 p-6 text-center">
              <p className="text-sm font-medium text-slate-600">
                Bạn chưa hoàn thành phiên luyện tập nào ở môn học này.
              </p>
              <LinkButton to="/practice" size="sm">
                Bắt đầu phiên đầu tiên
              </LinkButton>
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {finishedSessions.map((session) => {
                const modeBadge = SESSION_MODE_BADGES[session.mode];
                const accuracyPct =
                  session.total > 0
                    ? Math.round((session.correct / session.total) * 100)
                    : 0;

                return (
                  <li
                    key={session.id}
                    className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${modeBadge.badgeClass}`}
                        >
                          {modeBadge.label}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDateTimeHCM(
                            session.finished_at ?? session.started_at
                          )}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs">
                        <span className="inline-flex items-center gap-1 font-bold text-emerald-700 tabular-nums">
                          <CheckCircle2 className="h-3.5 w-3.5" aria-hidden="true" />
                          {`${session.correct}/${session.total} câu đúng (${accuracyPct}%)`}
                        </span>
                        <span className="text-slate-400">•</span>
                        <span className="text-slate-600 tabular-nums">
                          {`Đã nộp ${session.submitted}/${session.total}`}
                        </span>
                      </div>
                    </div>
                    <LinkButton
                      to={`/practice/sessions/${session.id}`}
                      variant="outline"
                      size="sm"
                      className="shrink-0 self-start sm:self-center"
                    >
                      Xem kết quả
                    </LinkButton>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
    </div>
  );
}
