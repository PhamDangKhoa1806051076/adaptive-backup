import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertCircle, ArrowRight, CheckCircle2, Clock } from "lucide-react";
import { Link, useNavigate } from "react-router-dom";
import { getAnalytics } from "../api/analytics";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type { SkillMasteryOut } from "../api/types";
import { NextStepPanel } from "../components/path/NextStepPanel";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { useSubject } from "../context/useSubject";
import { formatDurationMMSS, toPercentage } from "../lib/format";

function SkillCompactRow({ item }: { item: SkillMasteryOut }) {
  const pct = toPercentage(item.p_mastery);
  const barColor =
    item.status === "mastered"
      ? "bg-emerald-500"
      : item.status === "learning"
        ? "bg-indigo-600"
        : "bg-slate-300";

  return (
    <div className="flex items-center justify-between gap-3 py-2">
      <div className="min-w-0 flex-1 space-y-1">
        <div className="flex items-center justify-between text-xs">
          <span className="truncate font-medium text-slate-800">
            {item.skill_name}
          </span>
          <span className="font-mono text-slate-500 tabular-nums">
            {`${pct}%`}
          </span>
        </div>
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
          <div
            className={`h-full rounded-full ${barColor}`}
            style={{ width: `${pct}%` }}
          />
        </div>
      </div>
      <Link
        to={`/practice?skill=${item.skill_id}`}
        className="shrink-0 rounded-md border border-slate-200 px-2 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
      >
        Luyện
      </Link>
    </div>
  );
}

export function Home() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { selectedSubject, effectiveSubjectId } = useSubject();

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

  const analyticsQuery = useQuery({
    queryKey: queryKeys.analytics(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getAnalytics(effectiveSubjectId)
        : Promise.resolve(null),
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

  const diagnosticMutation = useMutation({
    mutationFn: () => {
      if (effectiveSubjectId === null) {
        throw new Error("Chưa chọn môn học");
      }
      return startSession({
        subject_id: effectiveSubjectId,
        mode: "adaptive",
        size: 10,
      });
    },
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });

  const masteryItems = masteryQuery.data ?? [];
  const totalSkills =
    masteryItems.length || selectedSubject?.skill_count || 0;
  const masteredCount = masteryItems.filter(
    (item) => item.status === "mastered"
  ).length;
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

  const activeSession = activeSessionsQuery.data?.[0] ?? null;
  const analytics = analyticsQuery.data ?? null;
  const topAlert = analytics?.alerts[0] ?? null;

  const isBrandNewLearner =
    masteryQuery.isSuccess &&
    lessonsQuery.isSuccess &&
    totalAttempts === 0 &&
    completedLessonsCount === 0 &&
    activeSession === null;

  const prioritySkills = [...masteryItems]
    .sort((a, b) => {
      const aOrder =
        a.status === "learning" ? 0 : a.status === "not_started" ? 1 : 2;
      const bOrder =
        b.status === "learning" ? 0 : b.status === "not_started" ? 1 : 2;
      if (aOrder !== bOrder) {
        return aOrder - bOrder;
      }
      return a.p_mastery - b.p_mastery;
    })
    .slice(0, 5);

  const upcomingLessons = [
    ...allLessons.filter((l) => l.progress.status === "in_progress"),
    ...allLessons.filter((l) => l.progress.status === "not_started"),
    ...allLessons.filter((l) => l.progress.status === "completed"),
  ].slice(0, 4);

  const firstLesson = allLessons[0] ?? null;

  return (
    <div className="space-y-6">
      {/* Khởi đầu cho học viên mới */}
      {isBrandNewLearner ? (
        <div className="flex flex-col justify-between gap-4 rounded-2xl border border-indigo-200 bg-white p-5 sm:flex-row sm:items-center">
          <div className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-indigo-600">
              Bắt đầu khóa học
            </p>
            <h1 className="text-base font-bold text-slate-900">
              Kiểm tra đầu vào hoặc học bài nền tảng đầu tiên
            </h1>
            <p className="text-sm text-slate-600">
              Làm 10 câu tổng hợp để hệ thống xác định các kỹ năng bạn đã nắm vững.
            </p>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2.5">
            <Button
              size="sm"
              isLoading={diagnosticMutation.isPending}
              onClick={() => diagnosticMutation.mutate()}
            >
              Kiểm tra đầu vào (10 câu)
            </Button>
            {firstLesson ? (
              <LinkButton
                to={`/lessons/${firstLesson.id}`}
                variant="outline"
                size="sm"
              >
                Học bài 1
              </LinkButton>
            ) : null}
          </div>
        </div>
      ) : null}

      {/* Hàng 1: Học tiếp + Tóm tắt tiến độ */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <NextStepPanel />
        </div>

        <div className="lg:col-span-5">
          <Card
            className="h-full"
            title="Tiến độ"
            headerAction={
              <Link
                to="/mastery"
                className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
              >
                <span>Chi tiết</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            }
          >
            <div className="space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <p className="text-xs text-slate-500">Bài giảng</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {`${completedLessonsCount}/${allLessons.length}`}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <p className="text-xs text-slate-500">Kỹ năng đạt</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {`${masteredCount}/${totalSkills}`}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <p className="text-xs text-slate-500">Độ chính xác</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {analytics && analytics.metrics.total_attempts > 0
                      ? `${toPercentage(analytics.metrics.overall_accuracy)}%`
                      : "—"}
                  </p>
                </div>
                <div className="rounded-xl border border-slate-100 bg-slate-50/70 p-3.5">
                  <p className="text-xs text-slate-500">Chuỗi ngày học</p>
                  <p className="mt-1 font-mono text-xl font-bold text-slate-900 tabular-nums">
                    {`${analytics?.metrics.current_streak_days ?? 0} ngày`}
                  </p>
                </div>
              </div>

              {topAlert ? (
                <div className="flex items-start justify-between gap-3 rounded-xl border border-amber-200/80 bg-amber-50/60 px-3.5 py-2.5 text-xs">
                  <div className="flex items-start gap-2">
                    <AlertCircle
                      className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                      aria-hidden="true"
                    />
                    <div>
                      <p className="font-semibold text-slate-900">
                        {topAlert.title}
                      </p>
                      <p className="mt-0.5 text-slate-600">{topAlert.message}</p>
                    </div>
                  </div>
                  {topAlert.action === "lesson" && topAlert.lesson_id ? (
                    <Link
                      to={`/lessons/${topAlert.lesson_id}`}
                      className="shrink-0 font-semibold text-indigo-600 hover:underline"
                    >
                      Xem bài
                    </Link>
                  ) : topAlert.action === "practice" && topAlert.skill_id ? (
                    <Link
                      to={`/practice?skill=${topAlert.skill_id}`}
                      className="shrink-0 font-semibold text-indigo-600 hover:underline"
                    >
                      Ôn ngay
                    </Link>
                  ) : null}
                </div>
              ) : analytics ? (
                <div className="flex items-center justify-between rounded-xl border border-slate-100 bg-slate-50/70 px-3.5 py-2.5 text-xs">
                  <span className="text-slate-500">Thói quen học:</span>
                  <span className="font-semibold text-slate-800">
                    {analytics.segment.label}
                  </span>
                </div>
              ) : null}
            </div>
          </Card>
        </div>
      </div>

      {/* Hàng 2: Bài giảng tiếp theo + Kỹ năng trọng tâm */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <Card
          title="Bài giảng"
          headerAction={
            <Link
              to="/courses"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              <span>Lộ trình đầy đủ</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          {upcomingLessons.length === 0 ? (
            <p className="py-4 text-sm text-slate-500">Chưa có bài giảng.</p>
          ) : (
            <ul className="divide-y divide-slate-100">
              {upcomingLessons.map((lesson) => {
                const isDone = lesson.progress.status === "completed";
                const isInProgress = lesson.progress.status === "in_progress";
                return (
                  <li
                    key={lesson.id}
                    className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        {isDone ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-emerald-500"
                            aria-hidden="true"
                          />
                        ) : (
                          <span
                            className={`h-2 w-2 shrink-0 rounded-full ${
                              isInProgress ? "bg-amber-500" : "bg-slate-300"
                            }`}
                          />
                        )}
                        <Link
                          to={`/lessons/${lesson.id}`}
                          className="truncate text-sm font-medium text-slate-900 hover:text-indigo-600"
                        >
                          {lesson.title}
                        </Link>
                      </div>
                      <div className="mt-0.5 flex items-center gap-2 pl-4 text-xs text-slate-400">
                        <span>{lesson.skillName}</span>
                        {lesson.duration_sec !== null ? (
                          <span className="inline-flex items-center gap-1 tabular-nums">
                            <Clock className="h-3 w-3" aria-hidden="true" />
                            {formatDurationMMSS(lesson.duration_sec)}
                          </span>
                        ) : null}
                      </div>
                    </div>
                    <Link
                      to={`/lessons/${lesson.id}`}
                      className="shrink-0 rounded-md border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      {isDone ? "Xem lại" : isInProgress ? "Học tiếp" : "Học"}
                    </Link>
                  </li>
                );
              })}
            </ul>
          )}
        </Card>

        <Card
          title="Kỹ năng cần tập trung"
          headerAction={
            <Link
              to="/practice"
              className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:text-indigo-700"
            >
              <span>Luyện tập</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          }
        >
          {prioritySkills.length === 0 ? (
            <p className="py-4 text-sm text-slate-500">Chưa có dữ liệu.</p>
          ) : (
            <div className="divide-y divide-slate-100">
              {prioritySkills.map((item) => (
                <SkillCompactRow key={item.skill_id} item={item} />
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
