import { Link } from "react-router-dom";
import { useCourseDetails } from "../api/content";
import { IconBook, IconChevronRight, IconPlay } from "../components/Icons";

export function LibraryPage() {
  const { data: courses, isPending, error } = useCourseDetails();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-medium text-ink">Thư viện học liệu</h1>
        <p className="mt-1 text-[13px] text-muted">Các khóa, chương và bài đang mở.</p>
      </div>

      {isPending && <div className="h-40 animate-pulse rounded-[22px] bg-white" />}
      {!isPending && error && (
        <p className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
          Không tải được học liệu.
        </p>
      )}

      {courses.map((course) => (
        <section key={course.id} className="rounded-[22px] bg-white px-6 py-6">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="text-[20px] font-medium text-ink">{course.title}</h2>
            <span className="text-[12px] text-muted">
              {course.unit_count} chương · {course.lesson_count} bài · {course.question_count} câu hỏi
            </span>
          </div>
          {course.description && (
            <p className="mt-2 max-w-[720px] text-[13px] leading-relaxed text-muted">
              {course.description}
            </p>
          )}
          <div className="mt-5 space-y-5">
            {course.units.map((unit) => (
              <div key={unit.id}>
                <p className="eyebrow text-[11px] text-muted">
                  Chương {unit.position} · {unit.title}
                </p>
                <ul className="mt-2 divide-y divide-line">
                  {unit.lessons.map((lesson) => (
                    <li key={lesson.id}>
                      <Link
                        to={`/bai-hoc/${lesson.id}`}
                        className="flex items-center gap-4 rounded-[12px] px-2 py-3 hover:bg-page"
                      >
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                          {lesson.has_video ? <IconPlay size={14} /> : <IconBook size={16} />}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-[14px] font-medium text-ink">
                            {lesson.title}
                          </span>
                          <span className="block text-[12px] text-muted">
                            {lesson.est_minutes} phút{lesson.has_video ? " · Video" : ""}
                          </span>
                        </span>
                        <IconChevronRight size={16} className="text-brand-ink" />
                      </Link>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  );
}
