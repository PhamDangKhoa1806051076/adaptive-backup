import { useQuery } from "@tanstack/react-query";
import {
  BookOpen,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  FileText,
  Lock,
  Play,
  PlayCircle,
  RefreshCw,
  Search,
  Sparkles,
  Target,
} from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type {
  LessonStatus,
  MasteryStatus,
  SkillLessonsOut,
  SkillMasteryOut,
} from "../api/types";
import { LessonStatusBadge } from "../components/lessons/LessonStatusBadge";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";
import { formatDurationMMSS, toPercentage } from "../lib/format";

type LessonFilter = "all" | LessonStatus;

const MASTERY_STATUS_CONFIG: Record<
  MasteryStatus,
  { label: string; badgeClass: string }
> = {
  not_started: {
    label: "Chưa học",
    badgeClass:
      "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
  },
  learning: {
    label: "Đang học",
    badgeClass:
      "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-500/20",
  },
  mastered: {
    label: "Thành thạo",
    badgeClass:
      "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-500/20",
  },
};

function getIncompletePrerequisiteNames(
  group: SkillLessonsOut,
  skillById: Map<number, SkillLessonsOut>
): string[] {
  const incompleteNames: string[] = [];
  for (const prereqSkillId of group.prerequisite_skill_ids) {
    const prereqGroup = skillById.get(prereqSkillId);
    if (!prereqGroup) {
      continue;
    }
    const isCompleted = prereqGroup.lessons.every(
      (lesson) => lesson.progress.status === "completed"
    );
    if (!isCompleted) {
      incompleteNames.push(prereqGroup.skill.name);
    }
  }
  return incompleteNames;
}

function SkillLessonGroupCard({
  moduleIndex,
  group,
  mastery,
  incompletePrerequisiteNames,
  isCollapsed,
  onToggleCollapse,
  statusFilter,
  searchQuery,
}: {
  moduleIndex: number;
  group: SkillLessonsOut;
  mastery: SkillMasteryOut | undefined;
  incompletePrerequisiteNames: string[];
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  statusFilter: LessonFilter;
  searchQuery: string;
}) {
  const masteryConfig = mastery ? MASTERY_STATUS_CONFIG[mastery.status] : null;
  const completedLessonsCount = group.lessons.filter(
    (lesson) => lesson.progress.status === "completed"
  ).length;
  const totalLessonsCount = group.lessons.length;
  const completionPct =
    totalLessonsCount > 0
      ? Math.round((completedLessonsCount / totalLessonsCount) * 100)
      : 0;
  const isModuleCompleted =
    totalLessonsCount > 0 && completedLessonsCount === totalLessonsCount;

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredLessons = group.lessons.filter((lesson) => {
    if (statusFilter !== "all" && lesson.progress.status !== statusFilter) {
      return false;
    }
    if (
      normalizedQuery.length > 0 &&
      !lesson.title.toLowerCase().includes(normalizedQuery) &&
      !group.skill.name.toLowerCase().includes(normalizedQuery)
    ) {
      return false;
    }
    return true;
  });

  if (
    (statusFilter !== "all" || normalizedQuery.length > 0) &&
    filteredLessons.length === 0
  ) {
    return null;
  }

  return (
    <div className="relative overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-2xs transition-all hover:border-slate-300/90">
      {/* Module Header */}
      <div className="flex flex-col gap-4 border-b border-slate-100 bg-slate-50/40 px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-6">
        <div className="flex min-w-0 flex-1 items-start gap-3.5">
          <div
            className={`flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl font-mono text-xs font-extrabold shadow-2xs ${
              isModuleCompleted
                ? "bg-emerald-600 text-white"
                : completedLessonsCount > 0
                  ? "bg-indigo-600 text-white"
                  : "bg-white text-slate-700 ring-1 ring-slate-200"
            }`}
          >
            {isModuleCompleted ? (
              <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <span>{String(moduleIndex).padStart(2, "0")}</span>
            )}
          </div>

          <div className="min-w-0 flex-1 space-y-1.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-600">
                {`Chuyên đề ${moduleIndex}`}
              </span>
              {mastery && masteryConfig ? (
                <span
                  className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold tabular-nums ${masteryConfig.badgeClass}`}
                >
                  {`Năng lực BKT ${toPercentage(mastery.p_mastery)}% · ${masteryConfig.label}`}
                </span>
              ) : null}
            </div>

            <h3 className="break-words text-base font-extrabold tracking-tight text-slate-900 sm:text-lg">
              {group.skill.name}
            </h3>

            <div className="flex flex-wrap items-center gap-3 pt-0.5">
              <div className="flex items-center gap-2">
                <div className="h-1.5 w-24 overflow-hidden rounded-full bg-slate-200">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isModuleCompleted ? "bg-emerald-500" : "bg-indigo-600"
                    }`}
                    style={{ width: `${completionPct}%` }}
                  />
                </div>
                <span className="font-mono text-xs font-semibold text-slate-600 tabular-nums">
                  {`Hoàn thành ${completedLessonsCount}/${totalLessonsCount} bài`}
                </span>
              </div>

              {incompletePrerequisiteNames.length > 0 ? (
                <span className="inline-flex items-center gap-1 rounded-lg bg-amber-50 px-2.5 py-0.5 text-xs font-medium text-amber-800 ring-1 ring-inset ring-amber-500/20">
                  <Lock className="h-3 w-3 shrink-0" aria-hidden="true" />
                  <span>{`Nên học trước: ${incompletePrerequisiteNames.join(", ")}`}</span>
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 self-end sm:self-center">
          <LinkButton
            to={`/practice?skill=${group.skill.id}`}
            variant="outline"
            size="sm"
          >
            <Target className="h-3.5 w-3.5 text-indigo-600" aria-hidden="true" />
            <span>Luyện kỹ năng</span>
          </LinkButton>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!isCollapsed}
            aria-label={
              isCollapsed
                ? `Mở rộng danh sách bài học ${group.skill.name}`
                : `Thu gọn danh sách bài học ${group.skill.name}`
            }
            className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-slate-200 bg-white text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            {isCollapsed ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
        </div>
      </div>

      {/* Lesson List */}
      {!isCollapsed ? (
        <ul className="divide-y divide-slate-100 px-5 py-2 sm:px-6">
          {filteredLessons.map((lesson) => {
            const isDone = lesson.progress.status === "completed";
            const isInProgress = lesson.progress.status === "in_progress";
            const actionLabel = isDone
              ? "Xem lại"
              : isInProgress
                ? "Tiếp tục"
                : "Vào học";

            return (
              <li
                key={lesson.id}
                className="group flex flex-col gap-3 py-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                  <div
                    className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-xs font-bold transition-colors ${
                      isDone
                        ? "bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20"
                        : isInProgress
                          ? "bg-amber-50 text-amber-600 ring-1 ring-amber-500/20"
                          : "bg-slate-100 text-slate-500 group-hover:bg-indigo-50 group-hover:text-indigo-600"
                    }`}
                  >
                    {isDone ? (
                      <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    ) : isInProgress ? (
                      <PlayCircle className="h-4 w-4" aria-hidden="true" />
                    ) : (
                      <span className="font-mono">{lesson.position}</span>
                    )}
                  </div>

                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="shrink-0 font-mono text-xs font-bold uppercase tracking-wide text-indigo-600 tabular-nums">
                        {`Bài ${lesson.position}`}
                      </span>
                      <Link
                        to={`/lessons/${lesson.id}`}
                        className="min-w-0 break-words text-sm font-bold text-slate-900 transition-colors hover:text-indigo-600 sm:text-base"
                      >
                        {lesson.title}
                      </Link>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <LessonStatusBadge status={lesson.progress.status} />

                      {lesson.has_video ? (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold tabular-nums text-indigo-700">
                          <Play
                            className="h-3 w-3 fill-current"
                            aria-hidden="true"
                          />
                          <span>
                            {lesson.duration_sec !== null
                              ? `Video · ${formatDurationMMSS(lesson.duration_sec)}`
                              : "Video"}
                          </span>
                        </span>
                      ) : (
                        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-slate-100 px-2.5 py-0.5 text-xs font-medium text-slate-600">
                          <FileText className="h-3 w-3" aria-hidden="true" />
                          <span>Bài đọc lý thuyết</span>
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <LinkButton
                  to={`/lessons/${lesson.id}`}
                  variant={isInProgress ? "primary" : "outline"}
                  size="sm"
                  className="shrink-0 self-start sm:self-center"
                >
                  {actionLabel}
                </LinkButton>
              </li>
            );
          })}
        </ul>
      ) : null}
    </div>
  );
}

export function Courses() {
  const {
    subjects,
    selectedSubject,
    effectiveSubjectId,
    setSelectedSubjectId,
    isPending: isSubjectsPending,
    isFetching: isSubjectsFetching,
    isError: isSubjectsError,
    error: subjectsError,
    refetchSubjects,
  } = useSubject();

  const [collapsedSkillIds, setCollapsedSkillIds] = useState<Set<number>>(
    () => new Set()
  );
  const [statusFilter, setStatusFilter] = useState<LessonFilter>("all");
  const [searchQuery, setSearchQuery] = useState("");

  const lessonsQuery = useQuery({
    queryKey: queryKeys.lessons(effectiveSubjectId ?? 0),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return getSubjectLessons(effectiveSubjectId);
    },
    enabled: effectiveSubjectId !== null,
  });

  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(effectiveSubjectId ?? 0),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return getMastery(effectiveSubjectId);
    },
    enabled: effectiveSubjectId !== null,
  });

  if (isSubjectsPending) {
    return (
      <Card title="Lộ trình Khóa học">
        <div className="flex items-center gap-3 py-8 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải danh sách môn học...
          </span>
        </div>
      </Card>
    );
  }

  if (isSubjectsError && subjects.length === 0) {
    return (
      <Card title="Lộ trình Khóa học">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải danh sách môn học">
            {extractApiErrorMessage(
              subjectsError,
              "Đã xảy ra lỗi khi tải danh sách môn học. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={() => void refetchSubjects()}
            isLoading={isSubjectsFetching}
            loadingText="Đang thử lại..."
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  if (subjects.length === 0) {
    return (
      <Card
        title="Lộ trình Khóa học"
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={isSubjectsFetching}
            loadingText="Đang làm mới..."
            onClick={() => void refetchSubjects()}
          >
            Làm mới
          </Button>
        }
      >
        <Alert variant="info">
          Chưa có môn học nào khả dụng để hiển thị bài giảng.
        </Alert>
      </Card>
    );
  }

  const skillGroups = lessonsQuery.data ?? [];
  const skillById = new Map(
    skillGroups.map((group) => [group.skill.id, group])
  );
  const masteryBySkillId = new Map(
    (masteryQuery.data ?? []).map((item) => [item.skill_id, item])
  );

  const allLessons = skillGroups.flatMap((g) => g.lessons);
  const completedCount = allLessons.filter(
    (l) => l.progress.status === "completed"
  ).length;
  const inProgressCount = allLessons.filter(
    (l) => l.progress.status === "in_progress"
  ).length;
  const videoLessonsCount = allLessons.filter((l) => l.has_video).length;
  const overallProgressPct =
    allLessons.length > 0
      ? Math.round((completedCount / allLessons.length) * 100)
      : 0;

  // Find next lesson to continue/start
  const nextResumeLesson =
    allLessons.find((l) => l.progress.status === "in_progress") ??
    allLessons.find((l) => l.progress.status === "not_started") ??
    null;

  const toggleSkillCollapse = (skillId: number) => {
    setCollapsedSkillIds((prev) => {
      const next = new Set(prev);
      if (next.has(skillId)) {
        next.delete(skillId);
      } else {
        next.add(skillId);
      }
      return next;
    });
  };

  return (
    <div className="space-y-6">
      <Card
        icon={<BookOpen className="h-5 w-5" aria-hidden="true" />}
        title="Lộ trình Khóa học & Bài giảng"
        description={
          selectedSubject
            ? `Môn học: ${selectedSubject.name}`
            : "Danh sách chuyên đề và bài giảng theo từng kỹ năng."
        }
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            {nextResumeLesson ? (
              <LinkButton to={`/lessons/${nextResumeLesson.id}`} size="sm">
                <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {nextResumeLesson.progress.status === "in_progress"
                    ? "Học tiếp bài đang dở"
                    : "Bắt đầu bài tiếp theo"}
                </span>
              </LinkButton>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              isLoading={lessonsQuery.isFetching || isSubjectsFetching}
              loadingText="Đang làm mới..."
              onClick={() => {
                if (isSubjectsError) {
                  void refetchSubjects();
                }
                if (effectiveSubjectId !== null) {
                  void lessonsQuery.refetch();
                  void masteryQuery.refetch();
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
          {subjects.length > 1 ? (
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                Chọn môn học
              </p>
              <div
                role="group"
                aria-label="Chọn môn học"
                className="flex flex-wrap gap-2"
              >
                {subjects.map((subject) => {
                  const isSelected = subject.id === effectiveSubjectId;
                  return (
                    <Button
                      key={subject.id}
                      size="sm"
                      variant={isSelected ? "primary" : "outline"}
                      aria-pressed={isSelected}
                      onClick={() => setSelectedSubjectId(subject.id)}
                    >
                      {subject.name}
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {allLessons.length > 0 ? (
            <div className="grid grid-cols-1 gap-4 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:grid-cols-4">
              <div className="sm:col-span-2 space-y-2">
                <div className="flex items-center justify-between text-xs font-semibold text-slate-600">
                  <span>Tiến độ hoàn thành toàn khóa</span>
                  <span className="font-mono text-sm font-extrabold text-indigo-700 tabular-nums">
                    {`${overallProgressPct}% (${completedCount}/${allLessons.length} bài)`}
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200">
                  <div
                    className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-teal-500 transition-all duration-300"
                    style={{ width: `${overallProgressPct}%` }}
                  />
                </div>
                <p className="text-xs text-slate-500">
                  {inProgressCount > 0
                    ? `Đang học dở ${inProgressCount} bài giảng · ${skillGroups.length} chuyên đề kỹ năng`
                    : `${skillGroups.length} chuyên đề kỹ năng được thiết kế theo thứ tự tiên quyết`}
                </p>
              </div>

              <div className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600">
                  <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Đã hoàn thành</p>
                  <p className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                    {`${completedCount} bài`}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-3 rounded-xl bg-white p-3 ring-1 ring-slate-200/70">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-indigo-600">
                  <Clock className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs text-slate-500">Video bài giảng</p>
                  <p className="font-mono text-lg font-extrabold text-slate-900 tabular-nums">
                    {`${videoLessonsCount} video`}
                  </p>
                </div>
              </div>
            </div>
          ) : null}

          {/* Search & Filter Toolbar */}
          {skillGroups.length > 0 ? (
            <div className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative flex-1 max-w-md">
                <Search
                  className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên bài giảng hoặc kỹ năng..."
                  aria-label="Tìm tên bài giảng hoặc kỹ năng"
                  className="w-full rounded-xl border border-slate-200 bg-white py-2 pl-10 pr-4 text-sm text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    { key: "all", label: "Tất cả" },
                    { key: "in_progress", label: "Đang học" },
                    { key: "not_started", label: "Chưa học" },
                    { key: "completed", label: "Đã xong" },
                  ] as const
                ).map((tab) => (
                  <button
                    key={tab.key}
                    type="button"
                    onClick={() => setStatusFilter(tab.key)}
                    className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                      statusFilter === tab.key
                        ? "bg-indigo-600 text-white shadow-2xs"
                        : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {lessonsQuery.isPending ? (
            <div className="flex items-center gap-3 py-4 text-slate-600">
              <Spinner size="md" className="text-indigo-600" />
              <span className="text-sm font-medium">
                Đang tải danh sách bài giảng...
              </span>
            </div>
          ) : null}

          {lessonsQuery.isError && !lessonsQuery.data ? (
            <div className="space-y-4">
              <Alert variant="error" title="Không thể tải danh sách bài giảng">
                {extractApiErrorMessage(
                  lessonsQuery.error,
                  "Đã xảy ra lỗi khi tải bài giảng. Vui lòng thử lại."
                )}
              </Alert>
              <Button
                onClick={() => void lessonsQuery.refetch()}
                isLoading={lessonsQuery.isFetching}
                loadingText="Đang thử lại..."
              >
                Thử lại
              </Button>
            </div>
          ) : null}

          {lessonsQuery.data && skillGroups.length === 0 ? (
            <Alert variant="info">
              Môn học này hiện chưa có bài giảng nào khả dụng.
            </Alert>
          ) : null}
        </div>
      </Card>

      {lessonsQuery.isError && lessonsQuery.data ? (
        <Alert
          variant="error"
          title="Không thể làm mới danh sách bài giảng"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void lessonsQuery.refetch()}
              isLoading={lessonsQuery.isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            lessonsQuery.error,
            "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      {skillGroups.length > 0 ? (
        <div className="space-y-4">
          {skillGroups.map((group, idx) => (
            <SkillLessonGroupCard
              key={group.skill.id}
              moduleIndex={idx + 1}
              group={group}
              mastery={masteryBySkillId.get(group.skill.id)}
              incompletePrerequisiteNames={getIncompletePrerequisiteNames(
                group,
                skillById
              )}
              isCollapsed={collapsedSkillIds.has(group.skill.id)}
              onToggleCollapse={() => toggleSkillCollapse(group.skill.id)}
              statusFilter={statusFilter}
              searchQuery={searchQuery}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
