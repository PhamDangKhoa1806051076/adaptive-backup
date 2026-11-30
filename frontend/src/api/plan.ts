import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { apiClient } from "./client";
import { getCourseCached } from "./content";
import { DEMO_MOCK_ENABLED, enrichPlan, saveDemoPlanItemFeedback } from "./demoMock";
import type {
  GoalIn,
  GoalOut,
  PlanItemFeedback,
  PlanItemFeedbackOut,
  PlanOut,
  RefreshOut,
} from "./types";

export async function getPlan(courseId: number): Promise<PlanOut> {
  const raw = (await apiClient.get<PlanOut>("/plans/current", { params: { course_id: courseId } }))
    .data;
  if (!DEMO_MOCK_ENABLED) return raw;
  let course;
  try {
    course = await getCourseCached(courseId);
  } catch {
    course = undefined;
  }
  return enrichPlan(raw, course);
}

export async function refreshPlan(courseId: number): Promise<RefreshOut> {
  return (
    await apiClient.post<RefreshOut>("/plans/refresh", null, { params: { course_id: courseId } })
  ).data;
}

export async function sendPlanItemFeedback(
  itemId: number,
  status: PlanItemFeedback
): Promise<PlanItemFeedbackOut> {
  if (DEMO_MOCK_ENABLED && itemId < 0) {
    saveDemoPlanItemFeedback(itemId, status);
    return {
      item: {
        id: itemId,
        day: "",
        position: 1,
        kind: "new_lesson",
        lesson_id: null,
        lesson_title: null,
        skill_id: null,
        skill_name: null,
        difficulty: null,
        minutes: 15,
        reason: "",
        status: status === "done" ? "done" : status === "too_hard" ? "skipped" : "todo",
      },
      replan_queued: false,
    };
  }
  return (await apiClient.patch<PlanItemFeedbackOut>(`/plans/items/${itemId}`, { status })).data;
}

export async function getGoal(courseId: number): Promise<GoalOut | null> {
  try {
    return (await apiClient.get<GoalOut | null>(`/courses/${courseId}/goal`)).data;
  } catch (err) {
    // Chưa ghi danh khóa thì chưa có mục tiêu
    if (axios.isAxiosError(err) && err.response?.status === 403) return null;
    throw err;
  }
}

export async function putGoal(courseId: number, data: GoalIn): Promise<GoalOut> {
  return (await apiClient.put<GoalOut>(`/courses/${courseId}/goal`, data)).data;
}

/** Lộ trình hiện tại; khi AI đang lập thì hỏi lại mỗi 3 giây. */
export function usePlan(courseId: number | undefined) {
  return useQuery({
    queryKey: ["plan", courseId],
    queryFn: () => getPlan(courseId as number),
    enabled: courseId !== undefined,
    refetchInterval: (query) => (query.state.data?.pending ? 3000 : false),
  });
}

export function useRefreshPlan(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => refreshPlan(courseId as number),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["plan", courseId] });
    },
  });
}

export function usePlanItemFeedback(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: PlanItemFeedback }) =>
      sendPlanItemFeedback(id, status),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["plan", courseId] });
    },
  });
}

export function useGoal(courseId: number | undefined) {
  return useQuery({
    queryKey: ["goal", courseId],
    queryFn: () => getGoal(courseId as number),
    enabled: courseId !== undefined,
  });
}

/** Lưu mục tiêu rồi xin AI lập lại lộ trình theo mục tiêu mới. */
export function useSaveGoal(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: GoalIn) => {
      const goal = await putGoal(courseId as number, data);
      await refreshPlan(courseId as number);
      return goal;
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ["goal", courseId] });
      void queryClient.invalidateQueries({ queryKey: ["plan", courseId] });
    },
  });
}
