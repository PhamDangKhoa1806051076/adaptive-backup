import type { PracticeSessionListParams } from "./types";

export const queryKeys = {
  subjects: ["subjects"] as const,
  skills: (subjectId: number) => ["skills", subjectId] as const,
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
  analyticsRoot: ["analytics"] as const,
  analytics: (subjectId: number) => ["analytics", subjectId] as const,
};
