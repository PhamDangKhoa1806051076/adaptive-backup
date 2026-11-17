import type { PracticeSessionListParams } from "./types";

export const queryKeys = {
  subjects: ["subjects"] as const,
  skills: (subjectId: number) => ["skills", subjectId] as const,
  units: (subjectId: number) => ["units", subjectId] as const,
  goal: (subjectId: number) => ["goal", subjectId] as const,
  planRoot: ["plan"] as const,
  plan: (subjectId: number) => ["plan", subjectId] as const,
  analytics: (subjectId: number) => ["analytics", subjectId] as const,
  todayRoot: ["today"] as const,
  today: (subjectId: number) => ["today", subjectId] as const,
  practiceSession: (id: number) => ["practice", "session", id] as const,
  practiceSessionsRoot: ["practice", "sessions"] as const,
  practiceSessions: (params?: PracticeSessionListParams) =>
    ["practice", "sessions", params ?? {}] as const,
  mastery: (subjectId: number) => ["mastery", subjectId] as const,
  lessonsRoot: ["lessons"] as const,
  lessons: (subjectId: number) => ["lessons", subjectId] as const,
  lesson: (id: number) => ["lesson", id] as const,
  recommendationsRoot: ["recommendations"] as const,
  recommendations: (subjectId: number) =>
    ["recommendations", subjectId] as const,
};
