import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";
import { getCourseCached } from "./content";
import {
  DEMO_MOCK_ENABLED,
  enrichBehaviorAnalysis,
  enrichMastery,
  enrichProfile,
  saveDemoInsightFeedback,
} from "./demoMock";
import type {
  BehaviorAnalysisOut,
  InsightFeedbackIn,
  InsightOut,
  LearnerProfileOut,
  MasteryOut,
  RefreshOut,
} from "./types";

async function safeCourse(courseId: number) {
  if (!DEMO_MOCK_ENABLED) return undefined;
  try {
    return await getCourseCached(courseId);
  } catch {
    return undefined;
  }
}

export async function getBehaviorAnalysis(courseId: number): Promise<BehaviorAnalysisOut> {
  const raw = (
    await apiClient.get<BehaviorAnalysisOut>("/insights/behavior", {
      params: { course_id: courseId },
    })
  ).data;
  if (!DEMO_MOCK_ENABLED) return raw;
  const course = await safeCourse(courseId);
  return enrichBehaviorAnalysis(raw, course);
}

export async function refreshBehaviorAnalysis(courseId: number): Promise<RefreshOut> {
  return (
    await apiClient.post<RefreshOut>("/insights/behavior/refresh", null, {
      params: { course_id: courseId },
    })
  ).data;
}

export async function sendInsightFeedback(
  insightId: number,
  data: InsightFeedbackIn
): Promise<InsightOut> {
  if (DEMO_MOCK_ENABLED && insightId < 0) {
    return saveDemoInsightFeedback(insightId, data);
  }
  return (await apiClient.patch<InsightOut>(`/insights/behavior/${insightId}/feedback`, data)).data;
}

export async function getProfile(courseId: number): Promise<LearnerProfileOut> {
  const raw = (
    await apiClient.get<LearnerProfileOut>("/profile", { params: { course_id: courseId } })
  ).data;
  if (!DEMO_MOCK_ENABLED || raw.data_quality.answers_total > 0) return raw;
  const course = await safeCourse(courseId);
  return enrichProfile(raw, course);
}

/** Nhận xét mới nhất; khi đang có lần phân tích chờ chạy thì hỏi lại mỗi 3 giây. */
export function useBehaviorAnalysis(courseId: number | undefined) {
  return useQuery({
    queryKey: ["behavior-analysis", courseId],
    queryFn: () => getBehaviorAnalysis(courseId as number),
    enabled: courseId !== undefined,
    refetchInterval: (query) => (query.state.data?.pending ? 3000 : false),
  });
}

export function useRefreshBehavior(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => refreshBehaviorAnalysis(courseId as number),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["behavior-analysis", courseId] });
    },
  });
}

/** Người học bấm "Đúng với mình" / "Chưa đúng"; lần phân tích sau AI đọc mã lý do. */
export function useInsightFeedback(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, data }: { id: number; data: InsightFeedbackIn }) =>
      sendInsightFeedback(id, data),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["behavior-analysis", courseId] });
    },
  });
}

export function useProfile(courseId: number | undefined) {
  return useQuery({
    queryKey: ["profile", courseId],
    queryFn: () => getProfile(courseId as number),
    enabled: courseId !== undefined,
  });
}

export async function getMastery(courseId: number): Promise<MasteryOut> {
  const raw = (
    await apiClient.get<MasteryOut>("/insights/mastery", { params: { course_id: courseId } })
  ).data;
  if (!DEMO_MOCK_ENABLED) return raw;
  const course = await safeCourse(courseId);
  return enrichMastery(raw, course);
}

export async function refreshMastery(courseId: number): Promise<RefreshOut> {
  return (
    await apiClient.post<RefreshOut>("/insights/mastery/refresh", null, {
      params: { course_id: courseId },
    })
  ).data;
}

/** Đánh giá năng lực mới nhất; khi đang chờ chạy thì hỏi lại mỗi 3 giây. */
export function useMastery(courseId: number | undefined) {
  return useQuery({
    queryKey: ["mastery", courseId],
    queryFn: () => getMastery(courseId as number),
    enabled: courseId !== undefined,
    refetchInterval: (query) => (query.state.data?.pending ? 3000 : false),
  });
}

export function useRefreshMastery(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => refreshMastery(courseId as number),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["mastery", courseId] });
    },
  });
}
