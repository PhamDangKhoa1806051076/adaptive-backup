import { useQuery } from "@tanstack/react-query";
import { CheckCircle2, Clock, Play } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { getAnalytics } from "../api/analytics";
import { extractApiErrorMessage } from "../api/errors";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type { SkillLessonsOut, SkillMasteryOut } from "../api/types";
import { LearningPathMap } from "../components/path/LearningPathMap";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";
import { formatDurationMMSS, toPercentage } from "../lib/format";

type ViewMode = "roadmap" | "syllabus";

function SyllabusGroupCard({
  index,
  group,
  mastery,
}: {
  index: number;
  group: SkillLessonsOut;
  mastery: SkillMasteryOut | undefined;
}) {
  const pct = mastery ? toPercentage(mastery.p_mastery) : 20;

  return (
    <div className="rounded-xl border border-slate-200 bg-white">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <div className="flex items-center gap-2.5">
          <span className="font-mono text-xs font-bold text-slate-400 tabular-nums">
            {String(index).padStart(2, "0")}
          </span>
          <h3 className="text-sm font-bold text-slate-900">
            {group.skill.name}
          </h3>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-xs text-slate-500 tabular-nums">
            {`Nắm vững ${pct}%`}
          </span>
          <Link
            to={`/practice?skill=${group.skill.id}`}
            className="rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
          >
            Luyện tập
          </Link>
        </div>
      </div>

      <ul className="divide-y divide-slate-100 px-5">
        {group.lessons.map((lesson) => {
          const isDone = lesson.progress.status === "completed";
          const isInProgress = lesson.progress.status === "in_progress";

          return (
            <li
              key={lesson.id}
              className="flex items-center justify-between gap-3 py-3"
            >
              <div className="flex min-w-0 flex-1 items-center gap-3">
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
                  className="truncate text-sm font-medium text-slate-800 hover:text-indigo-600"
                >
                  {lesson.title}
                </Link>
                {lesson.has_video ? (
                  <span className="inline-flex shrink-0 items-center gap-1 text-xs text-slate-400 tabular-nums">
                    <Play className="h-3 w-3" aria-hidden="true" />
                    {lesson.duration_sec !== null
                      ? formatDurationMMSS(lesson.duration_sec)
                      : "Video"}
                  </span>
                ) : null}
              </div>

              <Link
                to={`/lessons/${lesson.id}`}
                className="shrink-0 rounded-lg border border-slate-200 px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
              >
                {isDone ? "Xem lại" : isInProgress ? "Học tiếp" : "Vào học"}
              </Link>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

export function Courses() {
  const {
    subjects,
    selectedSubject,
    effectiveSubjectId,
    isPending: isSubjectsPending,
    isFetching: isSubjectsFetching,
    isError: isSubjectsError,
    error: subjectsError,
    refetchSubjects,
  } = useSubject();

  const [viewMode, setViewMode] = useState<ViewMode>("roadmap");

  const lessonsQuery = useQuery({
    queryKey: queryKeys.lessons(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getSubjectLessons(effectiveSubjectId)
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getMastery(effectiveSubjectId)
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

  if (isSubjectsPending) {
    return (
      <Card title="Khóa học">
        <div className="flex items-center gap-2.5 py-6 text-slate-500">
          <Spinner size="sm" className="text-indigo-600" />
          <span className="text-sm">Đang tải khóa học...</span>
        </div>
      </Card>
    );
  }

  if (isSubjectsError && subjects.length === 0) {
    return (
      <Card title="Khóa học">
        <div className="space-y-3">
          <Alert variant="error">
            {extractApiErrorMessage(
              subjectsError,
              "Không thể tải danh sách môn học."
            )}
          </Alert>
          <Button
            size="sm"
            onClick={() => void refetchSubjects()}
            isLoading={isSubjectsFetching}
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  const skillGroups = lessonsQuery.data ?? [];
  const masteryBySkillId = new Map(
    (masteryQuery.data ?? []).map((item) => [item.skill_id, item])
  );
  const analyticsSkillById = new Map(
    (analyticsQuery.data?.skills ?? []).map((item) => [item.skill_id, item])
  );

  const allLessons = skillGroups.flatMap((g) => g.lessons);
  const completedCount = allLessons.filter(
    (l) => l.progress.status === "completed"
  ).length;
  const nextLesson =
    allLessons.find((l) => l.progress.status === "in_progress") ??
    allLessons.find((l) => l.progress.status === "not_started") ??
    null;

  return (
    <div className="space-y-6">
      {/* Header tóm tắt khóa học */}
      <div className="flex flex-col justify-between gap-4 rounded-2xl border border-slate-200 bg-white p-5 sm:flex-row sm:items-center">
        <div className="space-y-1">
          <h1 className="text-lg font-bold text-slate-900">
            {selectedSubject?.name ?? "Khóa học"}
          </h1>
          <div className="flex flex-wrap items-center gap-3 text-xs text-slate-500">
            <span>{`${skillGroups.length} chuyên đề`}</span>
            <span>·</span>
            <span className="inline-flex items-center gap-1 tabular-nums">
              <Clock className="h-3.5 w-3.5" aria-hidden="true" />
              {`Đã hoàn thành ${completedCount}/${allLessons.length} bài`}
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="inline-flex rounded-lg border border-slate-200 bg-slate-50 p-0.5">
            <button
              type="button"
              onClick={() => setViewMode("roadmap")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                viewMode === "roadmap"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Lộ trình
            </button>
            <button
              type="button"
              onClick={() => setViewMode("syllabus")}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer ${
                viewMode === "syllabus"
                  ? "bg-white text-slate-900 shadow-2xs"
                  : "text-slate-600 hover:text-slate-900"
              }`}
            >
              Bài giảng
            </button>
          </div>

          {nextLesson ? (
            <LinkButton to={`/lessons/${nextLesson.id}`} size="sm">
              {nextLesson.progress.status === "in_progress"
                ? "Học tiếp"
                : "Bắt đầu học"}
            </LinkButton>
          ) : null}
        </div>
      </div>

      {lessonsQuery.isPending ? (
        <Card>
          <div className="flex items-center gap-2.5 py-6 text-slate-500">
            <Spinner size="sm" className="text-indigo-600" />
            <span className="text-sm">Đang tải chương trình học...</span>
          </div>
        </Card>
      ) : lessonsQuery.isError && !lessonsQuery.data ? (
        <Card>
          <div className="space-y-3">
            <Alert variant="error">
              {extractApiErrorMessage(
                lessonsQuery.error,
                "Không thể tải danh sách bài giảng."
              )}
            </Alert>
            <Button
              size="sm"
              onClick={() => void lessonsQuery.refetch()}
              isLoading={lessonsQuery.isFetching}
            >
              Thử lại
            </Button>
          </div>
        </Card>
      ) : skillGroups.length === 0 ? (
        <Card>
          <p className="py-4 text-sm text-slate-500">
            Chưa có bài giảng cho môn học này.
          </p>
        </Card>
      ) : viewMode === "roadmap" ? (
        <LearningPathMap
          skillGroups={skillGroups}
          masteryBySkillId={masteryBySkillId}
          analyticsSkillById={analyticsSkillById}
        />
      ) : (
        <div className="space-y-3">
          {skillGroups.map((group, idx) => (
            <SyllabusGroupCard
              key={group.skill.id}
              index={idx + 1}
              group={group}
              mastery={masteryBySkillId.get(group.skill.id)}
            />
          ))}
        </div>
      )}
    </div>
  );
}
