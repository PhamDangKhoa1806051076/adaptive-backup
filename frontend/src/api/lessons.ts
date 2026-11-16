import { apiClient } from "./client";
import type {
  LessonDetailOut,
  LessonProgressIn,
  LessonProgressOut,
  LessonProgressRecordOut,
  SkillLessonsOut,
} from "./types";

export async function getSubjectLessons(
  subjectId: number
): Promise<SkillLessonsOut[]> {
  const response = await apiClient.get<SkillLessonsOut[]>(
    `/subjects/${subjectId}/lessons`
  );
  return response.data;
}

export async function getLesson(lessonId: number): Promise<LessonDetailOut> {
  const response = await apiClient.get<LessonDetailOut>(
    `/lessons/${lessonId}`
  );
  return response.data;
}

export async function openLesson(lessonId: number): Promise<LessonProgressOut> {
  const response = await apiClient.post<LessonProgressOut>(
    `/lessons/${lessonId}/open`
  );
  return response.data;
}

export async function recordLessonProgress(
  lessonId: number,
  payload: LessonProgressIn
): Promise<LessonProgressRecordOut> {
  const response = await apiClient.post<LessonProgressRecordOut>(
    `/lessons/${lessonId}/progress`,
    payload
  );
  return response.data;
}

export async function completeLesson(
  lessonId: number
): Promise<LessonProgressOut> {
  const response = await apiClient.post<LessonProgressOut>(
    `/lessons/${lessonId}/complete`
  );
  return response.data;
}
