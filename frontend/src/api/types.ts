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
