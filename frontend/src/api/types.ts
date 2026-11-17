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
  unit_id: number | null;
  position: number;
}

export interface UnitTestStatsOut {
  attempts: number;
  best_correct: number;
  best_total: number;
  best_score: number;
  last_correct: number;
  last_total: number;
  last_finished_at: string;
  passed: boolean;
}

/** Chương của khóa: kỹ năng theo thứ tự và kết quả kiểm tra chương. */
export interface UnitOut {
  id: number;
  code: string;
  title: string;
  short_title: string;
  position: number;
  skill_ids: number[];
  test: UnitTestStatsOut | null;
}

export interface PassageOut {
  id: number;
  content: string;
}

export type QuestionType = "single_choice";

export type PracticeMode =
  | "practice"
  | "adaptive"
  | "mock"
  | "unit_test"
  | "placement";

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
  unit_id?: number | null;
}

export interface PracticeSessionOut {
  id: number;
  subject_id: number;
  mode: PracticeMode;
  unit_id?: number | null;
  started_at: string;
  finished_at: string | null;
  total: number;
  correct: number;
  /** Chỉ có ở bài thi thử. */
  deadline_at?: string | null;
  /** Thi thử: số câu đúng dự đoán lúc tạo đề và độ lệch chuẩn. */
  predicted_correct?: number | null;
  predicted_sd?: number | null;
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
  /** Trả lời quá nhanh: lượt được lưu nhưng không tính vào năng lực */
  is_rapid_guess: boolean;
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
  | "EARLY_REVIEW"
  | "RUSHING"
  | "REVIEW_FIRST";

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

// ---------- Mục tiêu, kiểm tra đầu vào, kế hoạch ----------

export interface GoalIn {
  target_percent: number;
  exam_date: string | null;
  daily_minutes: number;
}

export interface GoalOut extends GoalIn {
  subject_id: number;
  updated_at: string;
}

export interface PlacementOut {
  session_id: number;
  finished_at: string | null;
  correct: number;
  total: number;
}

export interface GoalStateOut {
  goal: GoalOut | null;
  placement: PlacementOut | null;
}

export type PlanStatus =
  | "no_goal"
  | "done"
  | "on_track"
  | "behind"
  | "no_date"
  | "unreachable";

export interface PlanOut {
  subject_id: number;
  status: PlanStatus;
  target_percent: number | null;
  current_percent: number;
  exam_date: string | null;
  days_left: number | null;
  daily_minutes: number | null;
  minutes_today: number;
  questions_needed: number;
  minutes_needed: number;
  minutes_needed_per_day: number | null;
  seconds_per_question: number;
  mock_expected_correct: number;
  mock_expected_sd: number;
  mock_size: number;
}

export type TodayTaskKind =
  | "resume"
  | "lesson"
  | "practice"
  | "review"
  | "unit_test"
  | "mock";

export interface TodayTaskOut {
  key: string;
  kind: TodayTaskKind;
  reason: string;
  skill_id: number | null;
  skill_name: string | null;
  lesson_id: number | null;
  unit_id: number | null;
  unit_title: string | null;
  session_id: number | null;
  size: number | null;
  minutes: number;
  done: boolean;
}

export interface TodayOut {
  subject_id: number;
  day: string;
  budget_minutes: number;
  planned_minutes: number;
  done_minutes: number;
  plan_status: PlanStatus;
  days_left: number | null;
  tasks: TodayTaskOut[];
}

// ---------- Phân tích học tập ----------

export interface PeriodMetricsOut {
  active_days: number;
  minutes: number;
  questions: number;
  accuracy: number | null;
  median_time_ms: number | null;
  rapid_guess_rate: number | null;
  sessions: number;
  abandoned_sessions: number;
  recommendations_shown: number;
  recommendations_accepted: number;
}

export interface AnalyticsSummaryOut {
  subject_id: number;
  this_week: PeriodMetricsOut;
  last_week: PeriodMetricsOut;
  daily: { day: string; minutes: number }[];
  flags: {
    rushing_skills: { skill_id: number; skill_name: string }[];
    short_sessions: boolean;
    cramming: boolean;
    overdue_reviews: number;
    review_first: boolean;
  };
}
