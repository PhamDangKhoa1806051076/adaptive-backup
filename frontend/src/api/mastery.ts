import { apiClient } from "./client";
import type { SkillMasteryOut } from "./types";

export async function getMastery(
  subjectId: number
): Promise<SkillMasteryOut[]> {
  const response = await apiClient.get<SkillMasteryOut[]>("/mastery", {
    params: { subject_id: subjectId },
  });
  return response.data;
}
