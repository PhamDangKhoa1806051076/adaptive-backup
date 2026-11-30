import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import { enrichTrackAdvice } from "./demoMock";
import type { RefreshOut, TrackAdviceOut, TrackListOut, TrackMatrixOut } from "./types";

/** Tham số track_code: bỏ trống là mục tiêu đang theo (hoặc mục tiêu đầu tiên nếu chưa chọn). */
function params(trackCode?: string | null) {
  return trackCode ? { track_code: trackCode } : undefined;
}

export async function getTracks(): Promise<TrackListOut> {
  return (await apiClient.get<TrackListOut>("/tracks")).data;
}

export async function getTrackMatrix(trackCode?: string | null): Promise<TrackMatrixOut> {
  return (await apiClient.get<TrackMatrixOut>("/tracks/matrix", { params: params(trackCode) }))
    .data;
}

export async function getTrackAdvice(trackCode?: string | null): Promise<TrackAdviceOut> {
  const raw = (await apiClient.get<TrackAdviceOut>("/tracks/advice", { params: params(trackCode) }))
    .data;
  return enrichTrackAdvice(raw);
}

export function useTracks() {
  return useQuery({ queryKey: ["tracks"], queryFn: getTracks });
}

export function useTrackMatrix(trackCode?: string | null) {
  return useQuery({
    queryKey: ["track-matrix", trackCode ?? null],
    queryFn: () => getTrackMatrix(trackCode),
    placeholderData: (prev) => prev, // đổi mục tiêu thì giữ bản đồ cũ tới khi có bản mới
  });
}

/** Lời khuyên liên môn; khi AI đang phân tích sâu thì hỏi lại mỗi 4 giây. */
export function useTrackAdvice(trackCode?: string | null) {
  return useQuery({
    queryKey: ["track-advice", trackCode ?? null],
    queryFn: () => getTrackAdvice(trackCode),
    refetchInterval: (query) => (query.state.data?.ai_pending ? 4000 : false),
  });
}

function useInvalidateTrack() {
  const queryClient = useQueryClient();
  return () =>
    Promise.all(
      ["tracks", "track-matrix", "track-advice"].map((key) =>
        queryClient.invalidateQueries({ queryKey: [key] })
      )
    );
}

export function useSetActiveTrack() {
  const invalidate = useInvalidateTrack();
  return useMutation({
    mutationFn: async (trackCode: string) =>
      (await apiClient.put<TrackMatrixOut>("/tracks/active", { track_code: trackCode })).data,
    onSuccess: () => invalidate(),
  });
}

export function useMarkBackground() {
  const invalidate = useInvalidateTrack();
  return useMutation({
    mutationFn: async ({ courseId, known }: { courseId: number; known: boolean }) =>
      (
        await apiClient.put<{ course_id: number; known: boolean }>(
          `/tracks/courses/${courseId}/background`,
          { known }
        )
      ).data,
    onSuccess: () => invalidate(),
  });
}

/** Xin AI phân tích sâu (chạy nền); kết quả tới qua useTrackAdvice. */
export function useRefreshTrackAdvice(trackCode?: string | null) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () =>
      (
        await apiClient.post<RefreshOut>("/tracks/advice/refresh", null, {
          params: params(trackCode),
        })
      ).data,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["track-advice"] }),
  });
}
