import type { ChapterView, SkillView } from "./course";

/** Các mục trong một bài: video (nếu có), lý thuyết, bài tập. */
export type StepKey = "video" | "ly-thuyet" | "bai-tap";

/** 0 chưa học, 1 đang học, 2 xong. */
export type StepStatus = 0 | 1 | 2;

export interface Step {
  key: StepKey;
  label: string;
  meta: string;
  status: StepStatus;
}

export interface StepRef {
  chapter: ChapterView;
  view: SkillView;
  /** Số thứ tự bài trong cả khóa, từ 1. */
  lessonNo: number;
  step: Step;
}

export const STEP_KEYS: ReadonlyArray<StepKey> = ["video", "ly-thuyet", "bai-tap"];
export const EXERCISE_SIZE = 10;

export function isStepKey(v: string | undefined): v is StepKey {
  return v !== undefined && (STEP_KEYS as readonly string[]).includes(v);
}

export function stepsOf(view: SkillView): Step[] {
  const steps: Step[] = [];
  const lesson = view.lesson;
  if (lesson) {
    const st = lesson.progress.status;
    const lessonStatus: StepStatus =
      st === "completed" ? 2 : st === "in_progress" ? 1 : 0;
    if (lesson.has_video) {
      steps.push({
        key: "video",
        label: "Video",
        meta: lesson.duration_sec
          ? `${Math.max(1, Math.round(lesson.duration_sec / 60))}'`
          : "",
        status: lessonStatus,
      });
    }
    steps.push({ key: "ly-thuyet", label: "Lý thuyết", meta: "đọc", status: lessonStatus });
  }
  steps.push({
    key: "bai-tap",
    label: "Bài tập",
    meta: `${EXERCISE_SIZE} câu`,
    status: view.level >= 2 ? 2 : view.attempts > 0 ? 1 : 0,
  });
  return steps;
}

/** Mọi mục của cả khóa theo thứ tự học, dùng cho Trước / Tiếp theo. */
export function flattenSteps(chapters: ChapterView[]): StepRef[] {
  const out: StepRef[] = [];
  let lessonNo = 0;
  for (const chapter of chapters) {
    for (const view of chapter.skills) {
      lessonNo += 1;
      for (const step of stepsOf(view)) out.push({ chapter, view, lessonNo, step });
    }
  }
  return out;
}

export function learnPath(
  skill: { id: number; subject_id: number },
  key: StepKey
): string {
  return `/learn/${skill.subject_id}/${skill.id}/${key}`;
}

export function coursePath(subjectId: number): string {
  return `/courses/${subjectId}`;
}

/** Mục nên học tiếp: mục đầu tiên chưa xong, hết thì mục cuối. */
export function nextStepRef(all: StepRef[]): StepRef | null {
  return all.find((r) => r.step.status !== 2) ?? all[all.length - 1] ?? null;
}

export function lessonDone(view: SkillView): boolean {
  return stepsOf(view).every((s) => s.status === 2);
}

/** Các tab trong một khóa; "" là tab Bài học. */
export type CourseTab = "" | "luyen-tap" | "kiem-tra" | "nang-luc" | "tien-do";

export const COURSE_TABS: ReadonlyArray<{ key: CourseTab; label: string }> = [
  { key: "", label: "Bài học" },
  { key: "luyen-tap", label: "Luyện tập" },
  { key: "kiem-tra", label: "Kiểm tra" },
  { key: "nang-luc", label: "Năng lực" },
  { key: "tien-do", label: "Tiến độ" },
];

export function courseTabPath(subjectId: number, tab: CourseTab): string {
  return tab ? `/courses/${subjectId}/${tab}` : `/courses/${subjectId}`;
}

export function parseId(v: string | undefined): number | null {
  if (!v || !/^\d+$/.test(v)) return null;
  const n = Number(v);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}
