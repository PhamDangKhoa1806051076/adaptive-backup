import type { CourseDetailOut, LessonBriefOut, SessionOut, SkillOut } from "../api/types";

export const DIFFICULTY_LABEL: Record<number, string> = {
  1: "Cơ bản",
  2: "Trung bình",
  3: "Nâng cao",
};

export const SESSION_END_BADGE: Record<string, { label: string; className: string }> = {
  submitted: { label: "Đã nộp bài", className: "bg-[#E8F4EF] text-ok" },
  abandoned: { label: "Dừng giữa chừng", className: "bg-[#FCF1EB] text-warn" },
  timeout: { label: "Hết hạn", className: "bg-[#FCF1EB] text-warn" },
};

export function formatDurationSec(totalSec: number): string {
  const sec = Math.max(0, Math.round(totalSec));
  if (sec < 60) {
    return `${sec} giây`;
  }
  const minutes = Math.floor(sec / 60);
  const rem = sec % 60;
  return rem > 0 ? `${minutes} phút ${rem} giây` : `${minutes} phút`;
}

export function findLessonInCourse(
  course: CourseDetailOut | undefined,
  lessonId: number | null
): LessonBriefOut | undefined {
  if (!course || lessonId === null) {
    return undefined;
  }
  for (const unit of course.units) {
    const found = unit.lessons.find((l) => l.id === lessonId);
    if (found) {
      return found;
    }
  }
  return undefined;
}

export function findSkillInCourse(
  course: CourseDetailOut | undefined,
  skillId: number | undefined
): SkillOut | undefined {
  if (!course || skillId === undefined) {
    return undefined;
  }
  return course.skills.find((s) => s.id === skillId);
}

export function findLessonForSkill(
  course: CourseDetailOut | undefined,
  skillId: number
): LessonBriefOut | undefined {
  if (!course) {
    return undefined;
  }
  for (const unit of course.units) {
    const found = unit.lessons.find((l) => l.skill_ids.includes(skillId));
    if (found) {
      return found;
    }
  }
  return undefined;
}

export function describeSession(
  session: SessionOut,
  course?: CourseDetailOut
): { title: string; modeLabel: string } {
  if (session.mode === "lesson_exercise") {
    const lesson = findLessonInCourse(course, session.lesson_id);
    return {
      modeLabel: "Bài tập theo bài",
      title: lesson ? `Bài tập: ${lesson.title}` : "Bài tập theo bài học",
    };
  }
  const firstSkillId = session.questions[0]?.skill_id;
  const skill = findSkillInCourse(course, firstSkillId);
  return {
    modeLabel: "Luyện theo kỹ năng",
    title: skill ? `Luyện tập · ${skill.name}` : "Luyện tập theo kỹ năng",
  };
}
