import { apiClient } from "./client";
import type {
  AnalyticsSummaryOut,
  GoalIn,
  GoalOut,
  GoalStateOut,
  PlanOut,
  TodayOut,
} from "./types";

export async function getGoalState(subjectId: number): Promise<GoalStateOut> {
  const response = await apiClient.get<GoalStateOut>(
    `/subjects/${subjectId}/goal`
  );
  return response.data;
}

export async function putGoal(
  subjectId: number,
  payload: GoalIn
): Promise<GoalOut> {
  const response = await apiClient.put<GoalOut>(
    `/subjects/${subjectId}/goal`,
    payload
  );
  return response.data;
}

export async function getPlan(subjectId: number): Promise<PlanOut> {
  const response = await apiClient.get<PlanOut>(`/subjects/${subjectId}/plan`);
  return response.data;
}

export async function getToday(subjectId: number): Promise<TodayOut> {
  const response = await apiClient.get<TodayOut>(
    `/subjects/${subjectId}/today`
  );
  return response.data;
}

export async function getAnalyticsSummary(
  subjectId: number
): Promise<AnalyticsSummaryOut> {
  const response = await apiClient.get<AnalyticsSummaryOut>(
    "/analytics/summary",
    { params: { subject_id: subjectId } }
  );
  return response.data;
}
