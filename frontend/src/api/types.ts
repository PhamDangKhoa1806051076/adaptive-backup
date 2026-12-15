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
  practice_question_count: number;
}

export interface LessonBriefOut {
  id: number;
  code: string;
  title: string;
  position: number;
  est_minutes: number;
  has_video: boolean;
  skill_ids: number[];
  exercise_count: number;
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
  exercise_count: number;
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

export type InsightFeedback = "agree" | "disagree";
export type FeedbackReason = "not_true" | "already_fixed" | "special_reason" | "unclear";

export interface InsightOut {
  id: number;
  kind: string;
  severity: InsightSeverity;
  summary: string;
  /** nguyên nhân có thể (AI phỏng đoán) */
  cause: string | null;
  /** điều bị ảnh hưởng (kỹ năng, mục tiêu) */
  impact: string | null;
  suggestion: string | null;
  /** chỉ số trong hồ sơ → giá trị, vd. "behavior.abandon_rate_30d": 0.75 */
  evidence: Record<string, number>;
  user_feedback: InsightFeedback | null;
  feedback_reason_code: FeedbackReason | null;
  feedback_note: string | null;
}

export interface InsightFeedbackIn {
  feedback: InsightFeedback;
  reason_code?: FeedbackReason | null;
  note?: string | null;
}

/** Nghỉ học lâu: code tính lúc mở trang, không qua AI. */
export interface InactivityAlertOut {
  days_inactive: number;
  days_left: number | null;
  severity: InsightSeverity;
  message: string;
  suggestion: string;
}

/** Một chỉ số đổi rõ giữa tuần trước và tuần này, câu chữ do code viết. */
export interface ChangeOut {
  metric: string;
  prev: number;
  now: number;
  n_prev: number;
  n_now: number;
  direction: "improved" | "worsened" | null;
  text: string;
}

export interface DismissedSignalOut {
  kind: string;
  reason: string;
}

export interface BehaviorAnalysisOut {
  state: "none" | "insufficient_data" | "ready";
  summary: string | null;
  insights: InsightOut[];
  generated_at: string | null;
  /** kết quả dựa trên dữ liệu tới lúc này */
  analyzed_until: string | null;
  model: string | null;
  pending: boolean;
  last_failed: boolean;
  /** số câu trong 30 ngày và số câu cần để phân tích */
  answers_count: number;
  min_answers: number;
  inactivity_alert: InactivityAlertOut | null;
  changes: ChangeOut[];
  /** tín hiệu code thấy nhưng AI bác, kèm lý do */
  dismissed_signals: DismissedSignalOut[];
  /** loại có tín hiệu nhưng để lần sau vì đã đủ 3 nhận định */
  deferred: string[];
}

export interface RefreshOut {
  queued: boolean;
  reason: "queued" | "already_pending" | "up_to_date" | "insufficient_data";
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
  repeated_wrong?: { questions: number; same_choice: number };
  frequent_wrong_choices: { question: string; chosen: string; times: number; why_wrong: string }[];
}

export interface LearnerProfileOut {
  generated_at: string;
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
  skills: ProfileSkill[];
  lessons: ProfileLesson[];
  recent_sessions: ProfileSession[];
  data_quality: { answers_total: number };
}

/* ---- Phiên làm bài (khớp backend app/modules/practice/schemas.py) ---- */

export type PracticeStartMode = "lesson_exercise" | "practice";
export type SessionEndReason = "submitted" | "abandoned" | "timeout";
export type SessionEventType =
  | "focus_lost"
  | "focus_back"
  | "idle_start"
  | "idle_end"
  | "hint_open";

export interface StartSessionIn {
  course_id: number;
  mode: PracticeStartMode;
  lesson_id?: number | null;
  skill_id?: number | null;
  difficulty?: 1 | 2 | 3 | null;
  size?: number;
  /** Phiên mở từ một việc luyện tập trong lộ trình */
  plan_item_id?: number | null;
}

export interface OptionOut {
  id: number;
  label: string;
  content: string;
}

export interface OptionReviewOut extends OptionOut {
  is_correct: boolean;
  rationale: string;
}

export interface AnswerResultOut {
  question_id: number;
  selected_option_id: number | null;
  is_correct: boolean;
  is_rapid_guess: boolean;
  correct_option_id: number;
  explanation: string;
  options: OptionReviewOut[];
}

export interface QuestionOut {
  id: number;
  position: number;
  skill_id: number;
  difficulty: number;
  content: string;
  passage: string | null;
  options: OptionOut[];
  result: AnswerResultOut | null;
}

export interface SessionOut {
  id: number;
  course_id: number;
  mode: PracticeStartMode | string;
  origin: string;
  lesson_id: number | null;
  unit_id: number | null;
  started_at: string;
  finished_at: string | null;
  end_reason: SessionEndReason | string | null;
  total: number;
  answered: number;
  correct: number;
  active_sec: number;
  questions: QuestionOut[];
}

export interface AnswerIn {
  question_id: number;
  selected_option_id: number | null;
  time_spent_ms: number;
  answer_changes?: number;
  used_hint?: boolean;
}

export interface SessionEventIn {
  type: SessionEventType;
  question_id?: number | null;
  at?: string;
  payload?: Record<string, unknown>;
}

export type FinishReason = "submitted" | "abandoned";

export interface SessionSummaryOut {
  id: number;
  end_reason: FinishReason | string;
  total: number;
  answered: number;
  correct: number;
  rapid_guesses: number;
  percent: number;
  active_sec: number;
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

/* ---- Mục tiêu học (backend app/modules/learning) ---- */

export interface GoalIn {
  target_percent: number;
  exam_date: string | null;
  daily_minutes: number;
}

export interface GoalOut extends GoalIn {
  course_id: number;
  updated_at: string;
}

/* ---- Lộ trình cá nhân hóa (backend app/modules/plan, app/modules/ai/plan.py) ---- */

export type LessonPlanStatus =
  | "continue"
  | "skip_mastered"
  | "review_urgent"
  | "extra_practice"
  | "locked";
export type PlanItemKind = "new_lesson" | "review" | "practice" | "unit_test" | "mock";
export type PlanItemStatus = "todo" | "done" | "skipped";

export interface LessonStateOut {
  lesson_id: number | null;
  code: string;
  title: string;
  unit: string | null;
  minutes: number | null;
  status: LessonPlanStatus;
  reason: string;
  done: boolean;
}

export interface PlanItemOut {
  id: number;
  day: string;
  position: number;
  kind: PlanItemKind;
  lesson_id: number | null;
  lesson_title: string | null;
  skill_id: number | null;
  skill_name: string | null;
  difficulty: 1 | 2 | 3 | null;
  minutes: number;
  reason: string;
  status: PlanItemStatus;
}

export interface PlanDayOut {
  day: string;
  minutes: number;
  items: PlanItemOut[];
}

export interface PlanGoalOut {
  daily_minutes: number;
  days_left: number | null;
  target_percent: number | null;
  set_by_learner: boolean;
}

export interface PlanOut {
  state: "none" | "ready";
  pending: boolean;
  last_failed: boolean;
  version: number | null;
  source: "ai" | "fallback" | null;
  on_track: boolean | null;
  summary: string | null;
  goal: PlanGoalOut | null;
  lessons: LessonStateOut[];
  days: PlanDayOut[];
  generated_at: string | null;
  model: string | null;
  adjusted: string[];
}

export type PlanItemFeedback = "done" | "too_hard" | "todo";

export interface PlanItemFeedbackOut {
  item: PlanItemOut;
  replan_queued: boolean;
}

/* ---- Định hướng đa môn – Tầng 1 (backend app/modules/track/schemas.py) ---- */

export type TrackKind = "major" | "career";
export type TrackImportance = "core" | "important" | "elective" | "optional";
export type TrackRing = "near" | "mid" | "far" | "completed";
export type TrackReadiness = "ready" | "in_progress" | "locked" | "completed";

export interface TrackBrief {
  id: number;
  code: string;
  title: string;
  kind: TrackKind;
  description: string;
}

export interface TrackListItem extends TrackBrief {
  core_count: number;
  total_courses: number;
}

export interface TrackListOut {
  active_track_code: string | null;
  tracks: TrackListItem[];
}

export interface TrackCourseRef {
  course_id: number;
  course_code: string;
  subject_code: string;
  title: string;
}

export interface TrackNode extends TrackCourseRef {
  importance: TrackImportance;
  weight: number;
  vector_similarity: number;
  effective_importance: number;
  distance: number;
  ring: TrackRing;
  readiness: TrackReadiness;
  prereq_depth: number;
  mastery_ratio: number;
  completed_lessons: number;
  total_lessons: number;
  is_background_known: boolean;
  missing_prerequisites: TrackCourseRef[];
  unlocks: TrackCourseRef[];
  reason: string;
  angle_deg: number;
}

export interface TrackEdge {
  from_course_id: number;
  from_subject_code: string;
  to_course_id: number;
  to_subject_code: string;
  satisfied: boolean;
}

export interface TrackSummary {
  total_courses: number;
  completed_count: number;
  near_count: number;
  mid_count: number;
  far_count: number;
  core_completed: number;
  core_total: number;
}

export interface TrackMatrixOut {
  has_selected_track: boolean;
  is_preview: boolean;
  active_track_code: string | null;
  track: TrackBrief;
  summary: TrackSummary;
  nodes: TrackNode[];
  edges: TrackEdge[];
}

export interface TrackAdviceFocus {
  course_id: number;
  subject_code: string;
  title: string;
  why: string;
}

export interface TrackAdviceOut {
  track_code: string;
  source: "ai" | "fallback";
  model: string | null;
  generated_at: string;
  headline: string;
  focus_now: TrackAdviceFocus[];
  warnings: string[];
  can_defer: string;
  ai_error: boolean;
  ai_pending: boolean;
}
