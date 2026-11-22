export type UserRole = "learner" | "teacher" | "admin";

export interface UserOut {
  id: number;
  email: string;
  full_name: string;
  role: UserRole;
  created_at: string;
}

export interface RegisterRequest {
  email: string;
  password: string;
  full_name: string;
}

export interface LoginRequest {
  email: string;
  password: string;
}

export interface TokenOut {
  access_token: string;
  token_type: string;
}

export interface ValidationErrorItem {
  type: string;
  loc: ReadonlyArray<string | number>;
  msg: string;
  input?: unknown;
  ctx?: Record<string, unknown>;
}

export interface ApiErrorBody {
  detail?: string | ValidationErrorItem[];
}

/* ---- Nội dung khóa học (khớp backend app/modules/content/schemas.py) ---- */

export interface CourseOut {
  id: number;
  code: string;
  title: string;
  description: string | null;
  unit_count: number;
  lesson_count: number;
  question_count: number;
}

export interface SkillOut {
  id: number;
  code: string;
  name: string;
  description: string | null;
  position: number;
  prerequisite_ids: number[];
  question_count: number;
}

export interface LessonBriefOut {
  id: number;
  code: string;
  title: string;
  position: number;
  est_minutes: number;
  has_video: boolean;
  skill_ids: number[];
}

export interface UnitOut {
  id: number;
  code: string;
  title: string;
  position: number;
  lessons: LessonBriefOut[];
}

export interface CourseDetailOut extends CourseOut {
  units: UnitOut[];
  skills: SkillOut[];
}

export interface VideoOut {
  provider: string;
  id: string;
  source: string;
  duration_sec: number;
}

export interface LessonOut {
  id: number;
  course_id: number;
  unit_id: number;
  code: string;
  title: string;
  position: number;
  body: string;
  est_minutes: number;
  video: VideoOut | null;
  skill_ids: number[];
}

export type LessonEventType =
  | "open"
  | "play"
  | "pause"
  | "seek"
  | "ended"
  | "complete"
  | "idle_start"
  | "idle_end"
  | "focus_lost"
  | "focus_back";

export interface LessonEventIn {
  type: LessonEventType;
  position_sec?: number;
  /** Thời điểm xảy ra trên máy người học (ISO), vì sự kiện được gửi theo lô */
  at?: string;
  payload?: Record<string, unknown>;
}

export interface LessonProgressOut {
  lesson_id: number;
  watched_sec: number;
  last_position_sec: number;
  duration_sec: number | null;
  completed_at: string | null;
  completed_via: "video" | "manual" | null;
}

/* ---- Nhận xét của AI về cách học (khớp backend app/modules/ai/schemas.py) ---- */

export type InsightSeverity = "low" | "medium" | "high";

export interface InsightOut {
  kind: string;
  severity: InsightSeverity;
  summary: string;
  suggestion: string | null;
  /** chỉ số trong hồ sơ → giá trị, vd. "activity.sessions.abandon_rate": 0.75 */
  evidence: Record<string, number>;
}

export interface BehaviorAnalysisOut {
  state: "none" | "insufficient_data" | "ready";
  summary: string | null;
  insights: InsightOut[];
  generated_at: string | null;
  model: string | null;
  pending: boolean;
  last_failed: boolean;
}

export interface RefreshOut {
  queued: boolean;
}

/* ---- Hồ sơ học (backend app/modules/profile/builder.py), chỉ phần giao diện dùng ---- */

export type DayPart = "sang" | "chieu" | "toi" | "khuya";

export interface ProfileLesson {
  lesson: string;
  title: string;
  state: "not_started" | "opened" | "completed";
  watched_percent: number | null;
}

export interface ProfileSession {
  date: string;
  mode: string;
  origin: string;
  end: "submitted" | "abandoned" | "timeout" | "open";
  total: number;
  answered: number;
  correct: number;
  active_min: number;
}

export interface ProfileSkill {
  skill: string;
  name: string;
  answers: number;
  correct_rate: number | null;
  recent_answers: number;
  recent_correct_rate: number | null;
  rapid_guesses_excluded: number;
  frequent_wrong_choices: { question: string; chosen: string; times: number; why_wrong: string }[];
}

export interface LearnerProfileOut {
  generated_at: string;
  skills: ProfileSkill[];
  activity: {
    last_active: string | null;
    days_since_last_active: number | null;
    active_days_7d: number;
    active_days_30d: number;
    study_minutes_7d: number;
    practice_minutes_7d: number;
    video_minutes_7d: number;
    sessions: {
      total: number;
      submitted: number;
      abandoned: number;
      timeout: number;
      open: number;
      abandon_rate: number | null;
    };
  };
  behavior: {
    window_days: number;
    answers: number;
    rapid_guess_rate: number | null;
    skip_rate: number | null;
    answer_change_rate: number | null;
    hint_rate: number | null;
    median_answer_sec: number | null;
    practice_sessions: number;
    focus_lost_per_session: number | null;
    idle_per_session: number | null;
    lesson_focus_lost: number;
    lesson_idle: number;
    time_of_day: Partial<Record<DayPart, number>>;
  };
  lessons: ProfileLesson[];
  recent_sessions: ProfileSession[];
  data_quality: { answers_total: number };
}

/* ---- Đánh giá năng lực và dự đoán (khớp backend app/modules/ai/schemas.py) ---- */

export type MasteryLevel = "not_started" | "attempted" | "familiar" | "proficient" | "mastered";
export type Confidence = "low" | "medium" | "high" | "insufficient_data";
export type MainError = "misconception" | "careless" | "guessing" | "none";

export interface SkillAssessmentOut {
  skill_id: number;
  skill: string;
  name: string;
  level: MasteryLevel;
  confidence: Confidence;
  main_error: MainError;
  reason: string;
  evidence: Record<string, number>;
}

export interface PredictionOut {
  low: number;
  high: number;
  reason: string;
  created_at: string;
  actual_percent: number | null;
}

export interface MasteryOut {
  state: "none" | "insufficient_data" | "ready";
  skills: SkillAssessmentOut[];
  prediction: PredictionOut | null;
  history: PredictionOut[];
  generated_at: string | null;
  model: string | null;
  pending: boolean;
  last_failed: boolean;
}
