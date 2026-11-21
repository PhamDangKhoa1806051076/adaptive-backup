import ReactMarkdown from "react-markdown";
import { Link, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useLesson } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { IconChevronLeft } from "../components/Icons";

/** Trang bài học tạm (chưa có thiết kế riêng): video + nội dung bài. */
export function LessonPage() {
  const { id } = useParams();
  const lessonId = Number(id);
  const { data: lesson, isPending, error } = useLesson(lessonId);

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

          {lesson.video?.provider === "youtube" && (
            <div className="aspect-video overflow-hidden rounded-[22px] bg-ink">
              <iframe
                src={`https://www.youtube-nocookie.com/embed/${encodeURIComponent(lesson.video.id)}`}
                title={`Video: ${lesson.title}`}
                allow="accelerometer; encrypted-media; picture-in-picture"
                allowFullScreen
                className="h-full w-full"
              />
            </div>
          )}

          <article className="prose prose-sm max-w-none rounded-[22px] bg-white px-6 py-7 text-[15px] sm:prose-base sm:px-9 prose-headings:font-semibold prose-a:text-brand-ink prose-code:before:content-none prose-code:after:content-none prose-table:text-[14px]">
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.body}</ReactMarkdown>
          </article>
        </>
      )}
    </div>
  );
}
