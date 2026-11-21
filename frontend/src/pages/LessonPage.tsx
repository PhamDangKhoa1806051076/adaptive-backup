import ReactMarkdown from "react-markdown";
import { Link, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useLesson } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { useLessonProgress } from "../api/learning";
import type { LessonProgressOut } from "../api/types";
import { IconChevronLeft } from "../components/Icons";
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

          {lesson.video?.provider === "youtube" && progress.data && (
            <YouTubeLessonPlayer
              videoId={lesson.video.id}
              title={lesson.title}
              durationSec={lesson.video.duration_sec}
              startSec={progress.data.last_position_sec}
              tracker={tracker}
            />
          )}
          {lesson.video?.provider === "youtube" && progress.isPending && (
            <div className="aspect-video animate-pulse rounded-[22px] bg-white" />
          )}

          <article className="prose prose-sm max-w-none rounded-[22px] bg-white px-6 py-7 text-[15px] sm:prose-base sm:px-9 prose-headings:font-semibold prose-a:text-brand-ink prose-code:before:content-none prose-code:after:content-none prose-table:text-[14px]">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.body}</ReactMarkdown>
          </article>

          {progress.data && <LessonFooter progress={progress.data} tracker={tracker} />}
        </>
      )}
    </div>
  );
}

function LessonFooter({
  progress,
  tracker,
}: {
  progress: LessonProgressOut;
  tracker: LessonTracker;
}) {
  const watched =
    progress.duration_sec && progress.duration_sec > 0
      ? Math.min(100, Math.round((100 * progress.watched_sec) / progress.duration_sec))
      : null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] bg-white px-6 py-4">
      <p className="text-[13px] text-muted">
        {watched !== null ? `Đã xem ${watched}% video` : "Bài đọc"}
      </p>
      {progress.completed_at ? (
        <span className="inline-flex h-[42px] items-center rounded-full bg-brand-soft px-5 text-[13px] font-medium text-brand-ink">
          Đã học xong bài này
        </span>
      ) : (
        <button
          type="button"
          onClick={() => {
            tracker.track("complete");
            tracker.flush();
          }}
          className="inline-flex h-[42px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black"
        >
          Đánh dấu đã học xong
        </button>
      )}
    </div>
  );
}
