import type { PracticeSessionListParams } from "./types";

export const queryKeys = {
  subjects: ["subjects"] as const,
  skills: (subjectId: number) => ["skills", subjectId] as const,
  practiceSession: (id: number) => ["practice", "session", id] as const,
  practiceSessionsRoot: ["practice", "sessions"] as const,
  practiceSessions: (params?: PracticeSessionListParams) =>
    ["practice", "sessions", params ?? {}] as const,
  mastery: (subjectId: number) => ["mastery", subjectId] as const,
};
