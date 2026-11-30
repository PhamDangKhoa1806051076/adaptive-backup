import { useQueries, useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import type { CourseDetailOut, CourseOut, LessonOut } from "./types";

export async function listCourses(): Promise<CourseOut[]> {
  return (await apiClient.get<CourseOut[]>("/courses")).data;
}

const courseCache = new Map<number, Promise<CourseDetailOut>>();

export async function getCourse(id: number): Promise<CourseDetailOut> {
  return (await apiClient.get<CourseDetailOut>(`/courses/${id}`)).data;
}

/** Bản có bộ đệm nhẹ trong phiên, dùng khi cần đọc danh sách chương/bài/kỹ năng cho lớp mô phỏng AI. */
export function getCourseCached(id: number): Promise<CourseDetailOut> {
  const hit = courseCache.get(id);
  if (hit) return hit;
  const req = getCourse(id).catch((err) => {
    courseCache.delete(id);
    throw err;
  });
  courseCache.set(id, req);
  return req;
}

export async function getLesson(id: number): Promise<LessonOut> {
  return (await apiClient.get<LessonOut>(`/lessons/${id}`)).data;
}

export function useCourses() {
  return useQuery({ queryKey: ["courses"], queryFn: listCourses, staleTime: 60_000 });
}

export function useCourse(id: number | undefined) {
  return useQuery({
    queryKey: ["course", id],
    queryFn: () => getCourse(id as number),
    enabled: id !== undefined && Number.isFinite(id),
    staleTime: 60_000,
  });
}

/** Danh sách khóa kèm chi tiết (chương, bài) của từng khóa. */
export function useCourseDetails() {
  const courses = useCourses();
  const details = useQueries({
    queries: (courses.data ?? []).map((c) => ({
      queryKey: ["course", c.id],
      queryFn: () => getCourse(c.id),
      staleTime: 60_000,
    })),
  });
  return {
    isPending: courses.isPending || details.some((d) => d.isPending),
    error: courses.error ?? details.find((d) => d.error)?.error ?? null,
    data: details.flatMap((d) => (d.data ? [d.data] : [])),
  };
}

export function useLesson(id: number) {
  return useQuery({
    queryKey: ["lesson", id],
    queryFn: () => getLesson(id),
    enabled: Number.isFinite(id),
  });
}

export interface LessonEntry {
  courseId: number;
  courseTitle: string;
  unitTitle: string;
  lessonId: number;
  /** mã bài, khớp `lessons[].lesson` trong hồ sơ người học */
  lessonCode: string;
  title: string;
  estMinutes: number;
  hasVideo: boolean;
}

/** Trải phẳng khóa → chương → bài theo đúng thứ tự. */
export function flattenLessons(courses: CourseDetailOut[]): LessonEntry[] {
  return courses.flatMap((c) =>
    c.units.flatMap((u) =>
      u.lessons.map((l) => ({
        courseId: c.id,
        courseTitle: c.title,
        unitTitle: u.title,
        lessonId: l.id,
        lessonCode: l.code,
        title: l.title,
        estMinutes: l.est_minutes,
        hasVideo: l.has_video,
      }))
    )
  );
}
