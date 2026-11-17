import { apiClient } from "./client";
import type { SkillOut, SubjectOut, UnitOut } from "./types";

export async function getSubjects(): Promise<SubjectOut[]> {
  const response = await apiClient.get<SubjectOut[]>("/subjects");
  return response.data;
}

export async function getSkills(subjectId: number): Promise<SkillOut[]> {
  const response = await apiClient.get<SkillOut[]>(
    `/subjects/${subjectId}/skills`
  );
  return response.data;
}

export async function getUnits(subjectId: number): Promise<UnitOut[]> {
  const response = await apiClient.get<UnitOut[]>(
    `/subjects/${subjectId}/units`
  );
  return response.data;
}
