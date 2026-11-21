import { useQuery } from "@tanstack/react-query";
import { apiClient, getAccessToken } from "./client";
import type { LessonEventIn, LessonProgressOut } from "./types";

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

/**
 * Gửi khi đóng tab hoặc rời trang: fetch keepalive vẫn chạy sau khi trang đóng
 * (axios không làm được). Lỗi bị bỏ qua vì trang đã đi.
 */
export function sendLessonEventsOnExit(lessonId: number, events: LessonEventIn[]): void {
  const token = getAccessToken();
  if (!token || events.length === 0) {
    return;
  }
  try {
    void fetch(`${apiClient.defaults.baseURL}/lessons/${lessonId}/events`, {
      method: "POST",
      keepalive: true,
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ events }),
    }).catch(() => undefined);
  } catch {
    // Trình duyệt không hỗ trợ keepalive: bỏ qua
  }
}

export function useLessonProgress(lessonId: number) {
  return useQuery({
    queryKey: ["lesson-progress", lessonId],
    queryFn: () => getLessonProgress(lessonId),
    enabled: Number.isFinite(lessonId),
  });
}
