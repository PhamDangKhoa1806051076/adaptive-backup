export type UserRole = "learner" | "admin";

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

export interface SubjectOut {
  id: number;
  code: string;
  name: string;
  description: string | null;
  skill_count: number;
  question_count: number;
}

export interface SkillOut {
  id: number;
  subject_id: number;
  code: string;
  name: string;
  description: string | null;
  question_count: number;
}

export interface PassageOut {
  id: number;
  content: string;
}

export type QuestionType = "single_choice";

export type PracticeMode = "practice" | "adaptive";

export interface PracticeOptionOut {
  id: number;
  label: string;
  content: string;
}

export interface PracticeQuestionOut {
  id: number;
  code: string;
  skill_id: number;
  skill_code: string | null;
  skill_name: string | null;
  type: QuestionType;
  content: string;
  passage: PassageOut | null;
  difficulty: number;
  options: PracticeOptionOut[];
}

export interface PracticeSessionCreateIn {
  subject_id: number;
  skill_ids?: number[] | null;
  size?: number;
  mode?: PracticeMode;
}

export interface PracticeSessionOut {
  id: number;
  subject_id: number;
  mode: PracticeMode;
  started_at: string;
  finished_at: string | null;
  total: number;
  correct: number;
}

export interface PracticeSessionStartOut {
  session: PracticeSessionOut;
  questions: PracticeQuestionOut[];
}

export interface PracticeSessionSummaryOut extends PracticeSessionOut {
  submitted: number;
}

export interface PracticeSessionListParams {
  subject_id?: number;
  status?: "active" | "finished";
  limit?: number;
}

export interface SubmitAnswerIn {
  question_id: number;
  option_id: number | null;
  time_spent_ms: number;
}

export interface OptionFeedbackOut {
  id: number;
  label: string;
  content: string;
  is_correct: boolean;
  rationale: string | null;
}

export interface QuestionFeedbackOut {
  question_id: number;
  correct_option_id: number;
  correct_option_label: string;
  explanation: string;
  options: OptionFeedbackOut[];
}

export interface SubmitAnswerOut extends QuestionFeedbackOut {
  attempt_id: number;
  session_id: number;
  selected_option_id: number | null;
  is_correct: boolean;
  selected_option_rationale: string | null;
  mastery_before: number | null;
  mastery_after: number | null;
}

export interface ResultCounts {
  total: number;
  answered: number;
  skipped: number;
  unanswered: number;
  correct: number;
  score: number;
  accuracy: number;
}

export interface SkillResultOut extends ResultCounts {
  skill_id: number;
  skill_code: string;
  skill_name: string;
  avg_time_spent_ms: number;
}

export interface PracticeSessionFinishOut extends ResultCounts {
  session_id: number;
  subject_id: number;
  started_at: string;
  finished_at: string;
  by_skill: SkillResultOut[];
}

export interface PracticeSessionDetailOut {
  session: PracticeSessionOut;
  questions: PracticeQuestionOut[];
  answers: SubmitAnswerOut[];
  result: PracticeSessionFinishOut | null;
  unanswered_feedbacks: QuestionFeedbackOut[];
}

export type MasteryStatus = "not_started" | "learning" | "mastered";

export interface SkillMasteryOut {
  skill_id: number;
  skill_name: string;
  p_mastery: number;
  predicted_correct: number;
  attempts_count: number;
  status: MasteryStatus;
}

export type LessonStatus = "not_started" | "in_progress" | "completed";

export type CompletedVia = "video" | "manual";

export type ProgressEventName = "play" | "pause" | "seek" | "heartbeat" | "ended";

export type VideoProvider = "youtube";

export interface LessonProgressOut {
  status: LessonStatus;
  watched_sec: number;
  last_position_sec: number;
  completed_at: string | null;
  completed_via: CompletedVia | null;
}

export interface LessonProgressIn {
  position_sec: number;
  event: ProgressEventName;
}

export interface LessonProgressRecordOut extends LessonProgressOut {
  just_completed: boolean;
}

export interface SkillRefOut {
  id: number;
  code: string;
  name: string;
}

export interface LessonVideoOut {
  provider: VideoProvider;
  id: string;
  source: string;
  duration_sec: number;
}

export interface LessonSummaryOut {
  id: number;
  code: string;
  title: string;
  position: number;
  has_video: boolean;
  duration_sec: number | null;
  progress: LessonProgressOut;
}

export interface SkillLessonsOut {
  skill: SkillRefOut;
  prerequisite_skill_ids: number[];
  lessons: LessonSummaryOut[];
}

export interface LessonDetailOut {
  id: number;
  code: string;
  title: string;
  position: number;
  body: string;
  skill: SkillRefOut;
  prerequisites: SkillRefOut[];
  video: LessonVideoOut | null;
  progress: LessonProgressOut;
}

export type ReasonCode =
  | "RESUME"
  | "STUCK"
  | "REVIEW_DUE"
  | "CONTINUE"
  | "NEW_LESSON"
  | "WEAKEST"
  | "EARLY_REVIEW";

export type RecommendationAction = "resume" | "lesson" | "practice";

export interface RecommendationOut {
  id: number;
  rank: number;
  reason_code: ReasonCode;
  action: RecommendationAction;
  skill_id: number | null;
  skill_name: string | null;
  lesson_id: number | null;
  session_id: number | null;
  p_mastery: number | null;
  message: string;
}

export interface RecommendationAcceptOut {
  id: number;
  accepted_at: string;
}

export type AlertCode =
  | "RAPID_GUESSING"
  | "SKIP_LESSON"
  | "WHEEL_SPINNING"
  | "HIGH_SKIP_RATE"
  | "REVIEW_OVERDUE";

export type AlertSeverity = "info" | "warning" | "danger";

export type AlertAction = "lesson" | "practice";

export type SegmentCode =
  | "NEW_EXPLORER"
  | "RUSHED_RESPONDER"
  | "PERSISTENT_STRUGGLER"
  | "PRACTICE_FIRST"
  | "METHODICAL_LEARNER";

export type ReadinessLevel = "starting" | "building" | "ready" | "mastered";

export interface DailyActivityOut {
  date: string;
  attempts_count: number;
  correct_count: number;
  study_time_sec: number;
  lessons_completed: number;
}

export interface BehaviorMetricsOut {
  total_study_time_sec: number;
  practice_time_sec: number;
  video_watch_time_sec: number;
  total_attempts: number;
  total_correct: number;
  overall_accuracy: number;
  avg_time_spent_ms: number;
  rapid_guess_count: number;
  rapid_guess_rate: number;
  skip_count: number;
  skip_rate: number;
  lessons_opened_count: number;
  lessons_completed_count: number;
  total_lessons_count: number;
  lesson_completion_rate: number;
  theory_first_rate: number;
  recommendation_acceptance_rate: number;
  active_days_count: number;
  current_streak_days: number;
  video_play_count: number;
  video_pause_count: number;
  video_seek_count: number;
  daily_activity: DailyActivityOut[];
}

export interface BehaviorAlertOut {
  code: AlertCode;
  severity: AlertSeverity;
  title: string;
  message: string;
  skill_id: number | null;
  lesson_id: number | null;
  action: AlertAction | null;
}

export interface LearnerSegmentOut {
  code: SegmentCode;
  label: string;
  summary: string;
  advice: string;
}

export interface MasteryTrajectoryPointOut {
  attempt_index: number;
  answered_at: string;
  skill_id: number;
  skill_name: string;
  is_correct: boolean;
  time_spent_ms: number;
  p_mastery_before: number;
  p_mastery_after: number;
  predicted_correct: number;
}

export interface SkillAnalyticsDetailOut {
  skill_id: number;
  skill_code: string;
  skill_name: string;
  description: string | null;
  depth: number;
  prerequisite_ids: number[];
  is_unlocked: boolean;
  status: MasteryStatus;
  p_mastery: number;
  predicted_correct: number;
  p_init: number;
  p_learn: number;
  p_guess: number;
  p_slip: number;
  attempts_count: number;
  correct_count: number;
  avg_time_spent_ms: number;
  lesson_id: number | null;
  lesson_status: LessonStatus;
  review_due_at: string | null;
  review_interval_days: number | null;
  review_reps: number | null;
}

export interface ReadinessForecastOut {
  readiness_score: number;
  readiness_level: ReadinessLevel;
  estimated_accuracy: number;
  mastered_skills: number;
  learning_skills: number;
  not_started_skills: number;
  total_skills: number;
}

export interface SubjectAnalyticsOut {
  subject_id: number;
  metrics: BehaviorMetricsOut;
  segment: LearnerSegmentOut;
  alerts: BehaviorAlertOut[];
  readiness: ReadinessForecastOut;
  skills: SkillAnalyticsDetailOut[];
  trajectory: MasteryTrajectoryPointOut[];
}
