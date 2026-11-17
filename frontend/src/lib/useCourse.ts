import { useQuery } from "@tanstack/react-query";
import { useParams } from "react-router-dom";
import { getSkills, getSubjects, getUnits } from "../api/content";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import { buildChapters } from "./course";
import { flattenSteps, parseId } from "./learn";

/**
 * Dữ liệu một khóa học (môn) dùng chung cho danh sách khóa, trang khóa và trang học bài.
 * Không truyền subjectId thì lấy khóa đầu tiên.
 */
export function useCourse(subjectId?: number | null) {
  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });
  const subjects = subjectsQuery.data ?? [];
  const subject =
    subjectId === undefined
      ? (subjects[0] ?? null)
      : (subjects.find((s) => s.id === subjectId) ?? null);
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

  const queries = [
    subjectsQuery,
    skillsQuery,
    masteryQuery,
    lessonsQuery,
    unitsQuery,
  ];
  const failed = queries.find((q) => q.isError && !q.data) ?? null;
  const pending =
    subjectsQuery.isPending || (enabled && queries.some((q) => q.isPending));
  const chapters = buildChapters(
    skillsQuery.data ?? [],
    masteryQuery.data ?? [],
    lessonsQuery.data ?? [],
    unitsQuery.data ?? []
  );
  const prereqs = new Map(
    (lessonsQuery.data ?? []).map((g) => [g.skill.id, g.prerequisite_skill_ids])
  );
  return {
    subjects,
    subject,
    sid,
    chapters,
    steps: flattenSteps(chapters),
    prereqs,
    failedError: failed?.error ?? null,
    pending,
  };
}

/** Mã khóa trong đường dẫn /courses/:subjectId/...; -1 nếu không hợp lệ. */
export function useCourseId(): number {
  const { subjectId } = useParams<{ subjectId: string }>();
  return parseId(subjectId) ?? -1;
}
