import { useQueries } from "@tanstack/react-query";
import { getBehaviorAnalysis, getMastery, getProfile } from "../api/insights";
import type {
  BehaviorAnalysisOut,
  CourseDetailOut,
  LearnerProfileOut,
  MasteryLevel,
  MasteryOut,
  SkillAssessmentOut,
} from "../api/types";

/** Quy mức năng lực (AI chọn) ra điểm 0–100, dùng chung cho Dashboard và trang Năng lực.
 *  Điểm quy ước của nhóm, nằm trong dải tỉ lệ đúng của mỗi mức (<50%, 50–70%, 70–85%, ≥85%). */
export const LEVEL_SCORE: Record<MasteryLevel, number> = {
  not_started: 0,
  attempted: 35,
  familiar: 60,
  proficient: 80,
  mastered: 95,
};

const LEVEL_ORDER: MasteryLevel[] = [
  "attempted",
  "familiar",
  "proficient",
  "mastered",
  "not_started",
];

export interface CourseOverview {
  course: CourseDetailOut;
  profile: LearnerProfileOut | undefined;
  mastery: MasteryOut | undefined;
  behavior: BehaviorAnalysisOut | undefined;
  /** điểm năng lực trung bình các kỹ năng đã học, null khi chưa có đánh giá */
  score: number | null;
  assessedSkills: number;
  completedLessons: number;
  submittedSessions: number;
  /** kỹ năng nên luyện tiếp: mức thấp nhất trong các kỹ năng đã có đánh giá */
  weakestSkill: SkillAssessmentOut | null;
}

function summarize(
  course: CourseDetailOut,
  profile: LearnerProfileOut | undefined,
  mastery: MasteryOut | undefined,
  behavior: BehaviorAnalysisOut | undefined
): CourseOverview {
  const assessed =
    mastery?.state === "ready" ? mastery.skills.filter((s) => s.level !== "not_started") : [];
  const score = assessed.length
    ? Math.round(assessed.reduce((sum, s) => sum + LEVEL_SCORE[s.level], 0) / assessed.length)
    : null;
  const weakest =
    [...assessed]
      .filter((s) => s.level !== "mastered")
      .sort((a, b) => LEVEL_ORDER.indexOf(a.level) - LEVEL_ORDER.indexOf(b.level))[0] ?? null;
  return {
    course,
    profile,
    mastery,
    behavior,
    score,
    assessedSkills: assessed.length,
    completedLessons: (profile?.lessons ?? []).filter((l) => l.state === "completed").length,
    submittedSessions: profile?.activity.sessions.submitted ?? 0,
    weakestSkill: weakest,
  };
}

/**
 * Hồ sơ, đánh giá năng lực và nhận xét hành vi của mọi khóa (dùng chung cache với trang
 * Hành vi và Năng lực); hai phần sau chỉ hỏi cho khóa đã có hoạt động. Khi AI còn đang chạy
 * nền thì tự hỏi lại mỗi 4 giây.
 */
export function useLearnerOverview(courses: CourseDetailOut[]) {
  const profiles = useQueries({
    queries: courses.map((c) => ({
      queryKey: ["profile", c.id],
      queryFn: () => getProfile(c.id),
    })),
  });
  // 8 khóa × 3 lần gọi là nhiều: kết quả AI chỉ hỏi cho khóa đã có hoạt động học
  const active = courses.map((_, i) => Boolean(profiles[i]?.data?.activity.last_active));
  const masteries = useQueries({
    queries: courses.map((c, i) => ({
      queryKey: ["mastery", c.id],
      queryFn: () => getMastery(c.id),
      enabled: active[i],
      refetchInterval: (q: { state: { data?: MasteryOut } }) =>
        q.state.data?.pending ? 4000 : false,
    })),
  });
  const behaviors = useQueries({
    queries: courses.map((c, i) => ({
      queryKey: ["behavior-analysis", c.id],
      queryFn: () => getBehaviorAnalysis(c.id),
      enabled: active[i],
      refetchInterval: (q: { state: { data?: BehaviorAnalysisOut } }) =>
        q.state.data?.pending ? 4000 : false,
    })),
  });

  const items = courses.map((c, i) =>
    summarize(c, profiles[i]?.data, masteries[i]?.data, behaviors[i]?.data)
  );
  // Query bị tắt (khóa chưa học) luôn ở trạng thái pending nên dùng isLoading cho phần AI
  const isPending = profiles.some((q) => q.isPending) || masteries.some((q) => q.isLoading);
  // Khóa để nêu bật: đã có đánh giá năng lực, rồi đã nộp bài, rồi khóa đầu tiên
  // Trong mỗi nhóm, ưu tiên khóa học gần đây nhất (khóa đang học, không phải khóa đứng đầu danh sách)
  const lastActive = (it: (typeof items)[number]) => it.profile?.activity.last_active ?? "";
  const recent = [...items].sort((a, b) => lastActive(b).localeCompare(lastActive(a)));
  const focus =
    recent.find((it) => it.score !== null) ??
    recent.find((it) => it.submittedSessions > 0) ??
    items[0];

  const scored = items.filter((it) => it.score !== null);
  const overallScore = scored.length
    ? Math.round(scored.reduce((sum, it) => sum + (it.score ?? 0), 0) / scored.length)
    : null;
  const activeDays7d = Math.max(0, ...items.map((it) => it.profile?.activity.active_days_7d ?? 0));
  const studyMinutes7d = items.reduce(
    (sum, it) => sum + (it.profile?.activity.study_minutes_7d ?? 0),
    0
  );
  const completedLessons = items.reduce((sum, it) => sum + it.completedLessons, 0);
  const aiPending = items.some((it) => it.mastery?.pending || it.behavior?.pending);

  return {
    items,
    focus,
    isPending,
    overallScore,
    activeDays7d,
    studyMinutes7d,
    completedLessons,
    aiPending,
  };
}
