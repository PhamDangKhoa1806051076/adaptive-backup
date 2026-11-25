import { useState } from "react";
import ReactMarkdown from "react-markdown";
import { Link, useNavigate, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useCourse, useLesson } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { useLessonProgress } from "../api/learning";
import { useCurrentSession, useStartSession } from "../api/practice";
import type { LessonOut, LessonProgressOut } from "../api/types";
import { IconChevronLeft } from "../components/Icons";
import { OpenSessionDialog } from "../components/PracticeDialogs";
import { YouTubeLessonPlayer } from "../components/YouTubeLessonPlayer";
import { useLessonTracker, type LessonTracker } from "../hooks/useLessonTracker";

/** Trang bài học tạm (chưa có thiết kế riêng): video + nội dung bài, có ghi hành vi học. */
export function LessonPage() {
  const { id } = useParams();
  const lessonId = Number(id);
  const { data: lesson, isPending, error } = useLesson(lessonId);
  const progress = useLessonProgress(lessonId);
  const tracker = useLessonTracker(lesson ? lessonId : Number.NaN);

  return (
    <div className="mx-auto max-w-[880px] space-y-5">
      <Link
        to="/thu-vien"
        className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
      >
        <IconChevronLeft size={16} /> Thư viện học liệu
      </Link>

      {isPending && <div className="h-72 animate-pulse rounded-[22px] bg-white" />}
      {error && (
        <p className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
          {extractApiErrorMessage(error, "Không tải được bài học.")}
        </p>
      )}

      {lesson && (
        <>
          <header>
            <h1 className="text-[26px] font-semibold leading-tight tracking-[-0.02em] text-ink">
              {lesson.title}
            </h1>
            <p className="mt-2 text-[13px] text-muted">Khoảng {lesson.est_minutes} phút</p>
          </header>

          {lesson.video?.provider === "youtube" && !progress.isPending && (
            <YouTubeLessonPlayer
              key={`player-${lesson.id}`}
              videoId={lesson.video.id}
              title={lesson.title}
              durationSec={lesson.video.duration_sec}
              startSec={progress.data?.last_position_sec ?? 0}
              tracker={tracker}
            />
          )}
          {lesson.video?.provider === "youtube" && progress.isPending && (
            <div className="aspect-video animate-pulse rounded-[22px] bg-white" />
          )}

          <article className="prose prose-sm max-w-none rounded-[22px] bg-white px-6 py-7 text-[15px] sm:prose-base sm:px-9 prose-headings:font-semibold prose-a:text-brand-ink prose-code:before:content-none prose-code:after:content-none prose-table:text-[14px]">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.body}</ReactMarkdown>
          </article>

          {!progress.isPending && (
            <LessonFooter
              key={`footer-${lesson.id}`}
              lesson={lesson}
              progress={progress.data ?? null}
              tracker={tracker}
            />
          )}
        </>
      )}
    </div>
  );
}

function LessonFooter({
  lesson,
  progress,
  tracker,
}: {
  lesson: LessonOut;
  progress: LessonProgressOut | null;
  tracker: LessonTracker;
}) {
  const navigate = useNavigate();
  const [isCompleting, setIsCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [confirmOpenSession, setConfirmOpenSession] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  const hasVideo = Boolean(lesson.video);
  const currentSession = useCurrentSession(lesson.exercise_count > 0 ? lesson.course_id : undefined);
  const course = useCourse(confirmOpenSession ? lesson.course_id : undefined);
  const startSession = useStartSession();

  const watched =
    progress && progress.duration_sec && progress.duration_sec > 0
      ? Math.min(100, Math.round((100 * progress.watched_sec) / progress.duration_sec))
      : null;

  const isCurrentLessonExercise =
    currentSession.data?.mode === "lesson_exercise" &&
    currentSession.data.lesson_id === lesson.id;

  const handleComplete = async () => {
    if (isCompleting) {
      return;
    }
    setIsCompleting(true);
    setCompleteError(null);
    try {
      await tracker.complete();
    } catch (err) {
      setCompleteError(extractApiErrorMessage(err, "Không lưu được trạng thái hoàn thành."));
    } finally {
      setIsCompleting(false);
    }
  };

  const launchExercise = async () => {
    setStartError(null);
    try {
      const s = await startSession.mutateAsync({
        course_id: lesson.course_id,
        mode: "lesson_exercise",
        lesson_id: lesson.id,
      });
      setConfirmOpenSession(false);
      navigate(`/luyen-tap/${s.id}`);
    } catch (err) {
      setStartError(extractApiErrorMessage(err, "Không mở được bài tập."));
    }
  };

  const handleExerciseClick = () => {
    if (currentSession.data) {
      setStartError(null);
      setConfirmOpenSession(true);
      return;
    }
    void launchExercise();
  };

  return (
    <div className="rounded-[22px] bg-white px-6 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-[13px] text-muted">
          {watched !== null ? `Đã xem ${watched}% video` : hasVideo ? "Bài học video" : "Bài đọc"}
        </p>

        <div className="flex flex-wrap items-center gap-2.5">
          {lesson.exercise_count > 0 &&
            (isCurrentLessonExercise && currentSession.data ? (
              <Link
                to={`/luyen-tap/${currentSession.data.id}`}
                className="inline-flex h-[42px] items-center rounded-full bg-brand-soft px-5 text-[13px] font-medium text-brand-ink hover:brightness-95"
              >
                Làm tiếp bài tập ({currentSession.data.answered}/{currentSession.data.total})
              </Link>
            ) : (
              <button
                type="button"
                disabled={currentSession.isPending || startSession.isPending}
                onClick={handleExerciseClick}
                className="inline-flex h-[42px] items-center rounded-full border border-field bg-white px-5 text-[13px] font-medium text-ink hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-60"
              >
                {startSession.isPending && !confirmOpenSession
                  ? "Đang mở bài tập..."
                  : `Làm bài tập (${lesson.exercise_count} câu)`}
              </button>
            ))}

          {progress?.completed_at ? (
            <span className="inline-flex h-[42px] items-center rounded-full bg-[#E8F4EF] px-5 text-[13px] font-medium text-ok">
              Đã học xong bài này
            </span>
          ) : (
            <button
              type="button"
              disabled={isCompleting}
              onClick={() => void handleComplete()}
              className="inline-flex h-[42px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCompleting ? "Đang lưu..." : "Đánh dấu đã học xong"}
            </button>
          )}
        </div>
      </div>
      {completeError && <p className="mt-2 text-[12px] text-warn">{completeError}</p>}
      {startError && !confirmOpenSession && (
        <p className="mt-2 text-[12px] text-warn">{startError}</p>
      )}

      <OpenSessionDialog
        open={confirmOpenSession}
        currentSession={currentSession.data ?? null}
        course={course.data}
        pending={startSession.isPending}
        error={confirmOpenSession ? startError : null}
        onContinueExisting={() => {
          if (currentSession.data) {
            setConfirmOpenSession(false);
            navigate(`/luyen-tap/${currentSession.data.id}`);
          }
        }}
        onAbandonAndStart={() => void launchExercise()}
        onClose={() => {
          setConfirmOpenSession(false);
          setStartError(null);
        }}
      />
    </div>
  );
}
