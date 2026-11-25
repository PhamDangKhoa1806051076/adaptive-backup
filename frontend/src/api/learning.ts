import { useQuery } from "@tanstack/react-query";
import { MAX_EVENT_BATCH, apiClient, sendEventsOnExit } from "./client";
import type { LessonEventIn, LessonProgressOut } from "./types";

export { MAX_EVENT_BATCH };

export async function getLessonProgress(lessonId: number): Promise<LessonProgressOut> {
  return (await apiClient.get<LessonProgressOut>(`/lessons/${lessonId}/progress`)).data;
}

export async function postLessonEvents(
  lessonId: number,
  events: LessonEventIn[]
): Promise<LessonProgressOut> {
  return (
    await apiClient.post<LessonProgressOut>(`/lessons/${lessonId}/events`, { events })
  ).data;
}

/** Gửi các sự kiện bài học còn chờ khi đóng tab hoặc rời trang. */
export function sendLessonEventsOnExit(lessonId: number, events: LessonEventIn[]): void {
  sendEventsOnExit(`/lessons/${lessonId}/events`, events);
}

export function useLessonProgress(lessonId: number) {
  return useQuery({
    queryKey: ["lesson-progress", lessonId],
    queryFn: () => getLessonProgress(lessonId),
    enabled: Number.isFinite(lessonId),
  });
}
