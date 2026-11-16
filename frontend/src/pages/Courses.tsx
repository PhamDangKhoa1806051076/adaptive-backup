import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link } from "react-router-dom";
import { getSubjects } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type {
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
import { formatDurationMMSS, toPercentage } from "../lib/format";

const MASTERY_STATUS_CONFIG: Record<
  MasteryStatus,
  { label: string; badgeClass: string }
> = {
  not_started: {
    label: "Chưa học",
    badgeClass: "bg-slate-100 text-slate-700",
  },
  learning: {
    label: "Đang học",
    badgeClass: "bg-amber-50 text-amber-700",
  },
  mastered: {
    label: "Thành thạo",
    badgeClass: "bg-emerald-50 text-emerald-700",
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
  group,
  mastery,
  incompletePrerequisiteNames,
}: {
  group: SkillLessonsOut;
  mastery: SkillMasteryOut | undefined;
  incompletePrerequisiteNames: string[];
}) {
  const masteryConfig = mastery ? MASTERY_STATUS_CONFIG[mastery.status] : null;
  const completedLessonsCount = group.lessons.filter(
    (lesson) => lesson.progress.status === "completed"
  ).length;

  return (
    <Card>
      <div className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-100 pb-4">
          <div className="min-w-0 flex-1 space-y-1">
            <h3 className="break-words text-base font-semibold text-slate-900">
              {group.skill.name}
            </h3>
            <p className="text-xs text-slate-500 tabular-nums">
              {`Hoàn thành ${completedLessonsCount}/${group.lessons.length} bài`}
            </p>
          </div>

          {mastery && masteryConfig ? (
            <span
              className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium tabular-nums ${masteryConfig.badgeClass}`}
            >
              {`Năng lực ${toPercentage(mastery.p_mastery)}% · ${masteryConfig.label}`}
            </span>
          ) : null}
        </div>

        {incompletePrerequisiteNames.length > 0 ? (
          <Alert variant="info">
            <p className="break-words">
              {`Nên học trước: ${incompletePrerequisiteNames.join(", ")}`}
            </p>
          </Alert>
        ) : null}

        <ul className="divide-y divide-slate-100">
          {group.lessons.map((lesson) => {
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
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                    <span className="shrink-0 text-xs font-semibold uppercase tracking-wide text-indigo-600 tabular-nums">
                      {`Bài ${lesson.position}`}
                    </span>
                    <Link
                      to={`/lessons/${lesson.id}`}
                      className="min-w-0 break-words text-sm font-semibold text-slate-900 transition-colors hover:text-indigo-600"
                    >
                      {lesson.title}
                    </Link>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <LessonStatusBadge status={lesson.progress.status} />

                    {lesson.has_video ? (
                      <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium tabular-nums text-indigo-700">
                        <svg
                          className="h-3.5 w-3.5 shrink-0"
                          viewBox="0 0 20 20"
                          fill="currentColor"
                          aria-hidden="true"
                        >
                          <path d="M6.3 2.841A1.5 1.5 0 004 4.11V15.89a1.5 1.5 0 002.3 1.269l9.344-5.89a1.5 1.5 0 000-2.538L6.3 2.84z" />
                        </svg>
                        <span>
                          {lesson.duration_sec !== null
                            ? `Video · ${formatDurationMMSS(lesson.duration_sec)}`
                            : "Video"}
                        </span>
                      </span>
                    ) : null}
                  </div>
                </div>

                <LinkButton
                  to={`/lessons/${lesson.id}`}
                  variant="outline"
                  size="sm"
                  className="shrink-0 self-start sm:self-center"
                >
                  {actionLabel}
                </LinkButton>
              </li>
            );
          })}
        </ul>
      </div>
    </Card>
  );
}

export function Courses() {
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    null
  );

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });

  const subjects = subjectsQuery.data ?? [];
  const selectedSubject =
    subjects.find((subject) => subject.id === selectedSubjectId) ??
    subjects[0] ??
    null;
  const effectiveSubjectId = selectedSubject ? selectedSubject.id : null;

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

  if (subjectsQuery.isPending) {
    return (
      <Card title="Khóa học">
        <div className="flex items-center gap-3 py-6 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải danh sách môn học...
          </span>
        </div>
      </Card>
    );
  }

  if (subjectsQuery.isError && !subjectsQuery.data) {
    return (
      <Card title="Khóa học">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải danh sách môn học">
            {extractApiErrorMessage(
              subjectsQuery.error,
              "Đã xảy ra lỗi khi tải danh sách môn học. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={() => void subjectsQuery.refetch()}
            isLoading={subjectsQuery.isFetching}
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
        title="Khóa học"
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={subjectsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={() => void subjectsQuery.refetch()}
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

  return (
    <div className="space-y-6">
      <Card
        title="Khóa học"
        description={
          selectedSubject
            ? `Môn học: ${selectedSubject.name}`
            : "Danh sách bài giảng theo từng kỹ năng."
        }
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={lessonsQuery.isFetching || subjectsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={() => {
              if (subjectsQuery.isError) {
                void subjectsQuery.refetch();
              }
              if (effectiveSubjectId !== null) {
                void lessonsQuery.refetch();
                void masteryQuery.refetch();
              }
            }}
          >
            Làm mới
          </Button>
        }
      >
        <div className="space-y-4">
          {subjects.length > 1 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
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
          {skillGroups.map((group) => (
            <SkillLessonGroupCard
              key={group.skill.id}
              group={group}
              mastery={masteryBySkillId.get(group.skill.id)}
              incompletePrerequisiteNames={getIncompletePrerequisiteNames(
                group,
                skillById
              )}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}
