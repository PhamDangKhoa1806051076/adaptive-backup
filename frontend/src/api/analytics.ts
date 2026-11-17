import { apiClient } from "./client";
import type { SubjectAnalyticsOut } from "./types";

export async function getAnalytics(
  subjectId: number
): Promise<SubjectAnalyticsOut> {
  const response = await apiClient.get<SubjectAnalyticsOut>("/analytics", {
    params: { subject_id: subjectId },
  });
  return response.data;
}
