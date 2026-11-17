import type {
  LessonSummaryOut,
  PracticeMode,
  PracticeSessionSummaryOut,
  SkillLessonsOut,
  SkillMasteryOut,
  SkillOut,
  UnitOut,
  UnitTestStatsOut,
} from "../api/types";

/**
 * Chương của khóa TOEIC Part 5–6. Mỗi chương gom các kỹ năng theo mã.
 * Kỹ năng không có trong danh sách được đưa vào chương "Khác" ở cuối.
 */
export interface ChapterDef {
  no: number;
  title: string;
  short: string;
  skillCodes: string[];
}

export const TOEIC_CHAPTERS: ReadonlyArray<ChapterDef> = [
  { no: 1, title: "Từ loại", short: "Từ loại", skillCodes: ["pos_noun", "pos_adverb", "comparative"] },
  { no: 2, title: "Động từ", short: "Động từ", skillCodes: ["verb_tense_basic", "verb_passive"] },
  { no: 3, title: "Đại từ và mệnh đề quan hệ", short: "Đại từ", skillCodes: ["pronoun", "relative_clause"] },
  { no: 4, title: "Liên từ và từ vựng", short: "Liên từ, từ vựng", skillCodes: ["conj_vs_prep", "vocab_collocation"] },
  { no: 5, title: "Part 6: Hoàn thành đoạn văn", short: "Part 6", skillCodes: ["p6_text_completion"] },
];

const SHORT_NAMES: Record<string, string> = {
  pos_noun: "Danh từ",
  pos_adverb: "Trạng từ",
  comparative: "So sánh",
  verb_tense_basic: "Thì cơ bản",
  verb_passive: "Câu bị động",
  pronoun: "Đại từ",
  relative_clause: "Mệnh đề quan hệ",
  conj_vs_prep: "Liên từ hay giới từ",
  vocab_collocation: "Từ vựng, cụm từ",
  p6_text_completion: "Hoàn thành đoạn văn",
};

export function shortSkillName(skill: Pick<SkillOut, "code" | "name">): string {
  return SHORT_NAMES[skill.code] ?? skill.name;
}

/**
 * Mức thành thạo hiển thị: 0 chưa học, 1 đã làm, 2 quen, 3 thành thạo,
 * 4 vững (thành thạo và đã đạt kiểm tra chương).
 */
export type Level = 0 | 1 | 2 | 3 | 4;

export const LEVEL_LABELS: Record<Level, string> = {
  0: "Chưa học",
  1: "Đã làm",
  2: "Quen",
  3: "Thành thạo",
  4: "Vững",
};

export const QUEN_THRESHOLD = 0.7;

export function levelOf(m: SkillMasteryOut | undefined): Level {
  if (!m || m.attempts_count === 0) return 0;
  if (m.status === "mastered") return 3;
  if (m.p_mastery >= QUEN_THRESHOLD) return 2;
  return 1;
}

export interface SkillView {
  skill: SkillOut;
  short: string;
  level: Level;
  pMastery: number;
  attempts: number;
  lesson: LessonSummaryOut | null;
  lessonDone: boolean;
}

export interface ChapterView {
  no: number;
  /** id chương trong DB; null khi dùng danh sách chương dự phòng */
  unitId: number | null;
  test: UnitTestStatsOut | null;
  title: string;
  short: string;
  skills: SkillView[];
  mastered: number;
  percent: number;
  lessonsDone: number;
}

export function buildChapters(
  skills: SkillOut[],
  mastery: SkillMasteryOut[],
  lessons: SkillLessonsOut[],
  units: UnitOut[] = []
): ChapterView[] {
  const masteryById = new Map(mastery.map((m) => [m.skill_id, m]));
  const lessonBySkill = new Map(
    lessons.map((l) => [l.skill.id, l.lessons[0] ?? null])
  );
  const toView = (skill: SkillOut): SkillView => {
    const m = masteryById.get(skill.id);
    const lesson = lessonBySkill.get(skill.id) ?? null;
    return {
      skill,
      short: shortSkillName(skill),
      level: levelOf(m),
      pMastery: m?.p_mastery ?? 0,
      attempts: m?.attempts_count ?? 0,
      lesson,
      lessonDone: lesson?.progress.status === "completed",
    };
  };
  const byCode = new Map(skills.map((s) => [s.code, s]));
  const used = new Set<string>();
  const chapters: ChapterView[] = [];
  if (units.length > 0) {
    // Chương lấy từ DB (bảng units); kỹ năng chưa xếp chương vào "Khác"
    const byId = new Map(skills.map((s) => [s.id, s]));
    for (const u of units) {
      const views = u.skill_ids
        .map((id) => byId.get(id))
        .filter((s): s is SkillOut => s !== undefined)
        .map(toView);
      if (u.test?.passed) {
        for (const v of views) if (v.level === 3) v.level = 4;
      }
      views.forEach((v) => used.add(v.skill.code));
      if (views.length > 0) {
        chapters.push(
          summarize(chapters.length + 1, u.title, u.short_title, views, u.id, u.test)
        );
      }
    }
    const rest = skills.filter((s) => !used.has(s.code)).map(toView);
    if (rest.length > 0) {
      chapters.push(summarize(chapters.length + 1, "Khác", "Khác", rest));
    }
    return chapters;
  }
  for (const def of TOEIC_CHAPTERS) {
    const views = def.skillCodes
      .map((c) => byCode.get(c))
      .filter((s): s is SkillOut => s !== undefined)
      .map(toView);
    views.forEach((v) => used.add(v.skill.code));
    if (views.length > 0) chapters.push(summarize(def.no, def.title, def.short, views));
  }
  const rest = skills.filter((s) => !used.has(s.code)).map(toView);
  if (rest.length > 0) {
    chapters.push(summarize(chapters.length + 1, "Khác", "Khác", rest));
  }
  return chapters;
}

function summarize(
  no: number,
  title: string,
  short: string,
  skills: SkillView[],
  unitId: number | null = null,
  test: UnitTestStatsOut | null = null
): ChapterView {
  const mastered = skills.filter((s) => s.level >= 3).length;
  return {
    no,
    unitId,
    test,
    title,
    short,
    skills,
    mastered,
    percent: skills.length ? Math.round((100 * mastered) / skills.length) : 0,
    lessonsDone: skills.filter((s) => s.lessonDone).length,
  };
}

// ---------- Thống kê hoạt động theo ngày (giờ Việt Nam) ----------

const DAY_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Asia/Ho_Chi_Minh",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function dayKey(d: Date | string): string {
  return DAY_FMT.format(typeof d === "string" ? new Date(d) : d);
}

function shiftDay(key: string, delta: number): string {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(Date.UTC(y, m - 1, d + delta));
  return t.toISOString().slice(0, 10);
}

const WEEKDAY = ["CN", "T2", "T3", "T4", "T5", "T6", "T7"];

export interface DayStat {
  key: string;
  label: string;
  questions: number;
  isToday: boolean;
}

export interface ActivityStats {
  streak: number;
  todayQuestions: number;
  totalQuestions: number;
  accuracy: number | null;
  week: DayStat[];
}

export function activityStats(
  sessions: PracticeSessionSummaryOut[],
  lessonCompletions: string[],
  now: Date = new Date()
): ActivityStats {
  const today = dayKey(now);
  const perDay = new Map<string, number>();
  const activeDays = new Set<string>();
  let correct = 0;
  let total = 0;
  for (const s of sessions) {
    if (s.submitted <= 0) continue;
    const k = dayKey(s.started_at);
    perDay.set(k, (perDay.get(k) ?? 0) + s.submitted);
    activeDays.add(k);
    total += s.submitted;
    correct += s.correct;
  }
  for (const c of lessonCompletions) activeDays.add(dayKey(c));

  let streak = 0;
  let cursor = activeDays.has(today) ? today : shiftDay(today, -1);
  while (activeDays.has(cursor)) {
    streak += 1;
    cursor = shiftDay(cursor, -1);
  }

  const week: DayStat[] = [];
  for (let i = 6; i >= 0; i -= 1) {
    const key = shiftDay(today, -i);
    const [y, m, d] = key.split("-").map(Number);
    const wd = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
    week.push({
      key,
      label: i === 0 ? "Nay" : WEEKDAY[wd],
      questions: perDay.get(key) ?? 0,
      isToday: i === 0,
    });
  }

  return {
    streak,
    todayQuestions: perDay.get(today) ?? 0,
    totalQuestions: total,
    accuracy: total > 0 ? correct / total : null,
    week,
  };
}

export const DAILY_QUESTION_GOAL = 20;

export const MODE_LABELS: Record<PracticeMode, string> = {
  practice: "Luyện tập",
  adaptive: "Luyện thông minh",
  mock: "Thi thử",
  unit_test: "Kiểm tra chương",
  placement: "Kiểm tra đầu vào",
};

/** Kiểm tra chương: 10 câu từ các kỹ năng của chương, đạt khi đúng từ 80%. */
export const UNIT_TEST_SIZE = 10;
export const UNIT_TEST_PASS_PERCENT = 80;

/** Phiên kiểu bài kiểm tra: nộp xong mới xem đáp án. */
export function isTestMode(mode: PracticeMode | undefined): boolean {
  return mode === "mock" || mode === "unit_test" || mode === "placement";
}

/** Thời gian thi thử: 20 câu, mỗi câu 45 giây (khớp với backend). */
export const MOCK_SIZE = 20;
export const MOCK_SECONDS_PER_QUESTION = 45;
