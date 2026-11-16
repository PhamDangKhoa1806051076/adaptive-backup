import { apiClient } from "./client";
import type { RecommendationAcceptOut, RecommendationOut } from "./types";

export async function getRecommendations(
  subjectId: number
): Promise<RecommendationOut[]> {
  const response = await apiClient.get<RecommendationOut[]>(
    "/recommendations",
    {
      params: { subject_id: subjectId },
    }
  );
  return response.data;
}

export async function acceptRecommendation(
  id: number
): Promise<RecommendationAcceptOut> {
  const response = await apiClient.post<RecommendationAcceptOut>(
    `/recommendations/${id}/accept`
  );
  return response.data;
}
