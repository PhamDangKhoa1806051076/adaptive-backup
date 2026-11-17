import { useQuery } from "@tanstack/react-query";
import { Link } from "react-router-dom";
import { getSubjects } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { queryKeys } from "../api/queryKeys";
import type { SubjectOut } from "../api/types";
import { Alert } from "../components/ui/Alert";
import { ArrowRight, PageHead, ghostBtn, primaryBtn } from "../components/ui/concept";
import { coursePath, learnPath, nextStepRef } from "../lib/learn";
import { useCourse } from "../lib/useCourse";

/** Ảnh bìa dạng chữ: mã khóa và các vạch chương, không dùng ảnh minh họa. */
function Cover({ subject, chapters }: { subject: SubjectOut; chapters: number }) {
  return (
    <div className="relative flex h-full min-h-[180px] flex-col justify-between overflow-hidden bg-accent-soft p-6">
      <span className="font-mono text-[10px] tracking-[0.16em] text-accent-deep uppercase">
        {chapters > 0 ? `${chapters} chương` : "Khóa học"}
      </span>
      <span className="font-serif text-[2.6rem] leading-none font-medium tracking-tight text-accent-deep italic">
        {subject.code.toUpperCase()}
      </span>
      <div className="flex gap-1.5">
        {Array.from({ length: Math.max(chapters, 3) }, (_, i) => (
          <span
            key={i}
            className={`h-1.5 flex-1 rounded-full ${i < chapters ? "bg-accent/45" : "bg-accent/15"}`}
          />
        ))}
      </div>
      <span
        aria-hidden="true"
        className="pointer-events-none absolute -top-10 -right-10 h-40 w-40 rounded-full border-[18px] border-accent/10"
      />
    </div>
  );
}

function CourseCard({ subject }: { subject: SubjectOut }) {
  const { chapters, steps, pending } = useCourse(subject.id);
  const lessons = chapters.reduce((a, c) => a + c.skills.length, 0);
  const done = steps.filter((r) => r.step.status === 2).length;
  const percent = steps.length ? Math.round((100 * done) / steps.length) : 0;
  const current = nextStepRef(steps);
  const empty = !pending && lessons === 0;

  return (
    <article className="panel grid overflow-hidden sm:grid-cols-[260px_1fr]">
      <Link to={coursePath(subject.id)} aria-label={subject.name} className="block h-full">
        <Cover subject={subject} chapters={chapters.length} />
      </Link>
      <div className="flex min-w-0 flex-col gap-3 p-6">
        <div>
          <Link
            to={coursePath(subject.id)}
            className="font-serif text-[1.55rem] leading-tight font-medium hover:text-accent-deep"
          >
            {subject.name}
          </Link>
          <div className="mt-1 font-mono text-[10.5px] tracking-wide text-ink-3 uppercase">
            {pending
              ? "…"
              : `${chapters.length} chương · ${lessons} bài · ${subject.question_count} câu hỏi`}
          </div>
        </div>
        {subject.description ? (
          <p className="line-clamp-2 text-[14.5px] text-ink-2">{subject.description}</p>
        ) : null}
        {empty ? (
          <p className="font-mono text-[11px] text-gold">Đang soạn nội dung</p>
        ) : (
          <div className="flex items-center gap-3">
            <div className="h-1 flex-1 overflow-hidden rounded-full bg-accent/15">
              <div className="h-full rounded-full bg-accent" style={{ width: `${percent}%` }} />
            </div>
            <span className="font-mono text-[11px] text-ink-2">{percent}% hoàn thành</span>
          </div>
        )}
        <div className="mt-auto flex flex-wrap items-center gap-3 pt-1">
          {current && !empty ? (
            <Link to={learnPath(current.view.skill, current.step.key)} className={primaryBtn}>
              {done > 0 ? "Tiếp tục" : "Bắt đầu khóa học"} <ArrowRight />
            </Link>
          ) : null}
          <Link to={coursePath(subject.id)} className={ghostBtn}>
            Nội dung khóa
          </Link>
          {current && done > 0 && !empty ? (
            <span className="text-[13px] text-ink-3">
              Tiếp: {current.step.label} · {current.view.short}
            </span>
          ) : null}
        </div>
      </div>
    </article>
  );
}

export function Courses() {
  const subjectsQuery = useQuery({ queryKey: queryKeys.subjects, queryFn: getSubjects });

  if (subjectsQuery.isError && !subjectsQuery.data) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được khóa học">
          {extractApiErrorMessage(subjectsQuery.error, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  if (subjectsQuery.isPending) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  const subjects = subjectsQuery.data ?? [];

  return (
    <div>
      <PageHead
        over="Khóa học"
        title={
          <>
            Khóa học <em className="font-normal text-accent italic">của tôi</em>
          </>
        }
        sub={`${subjects.length} khóa`}
      />
      {subjects.length === 0 ? (
        <div className="py-12">
          <Alert variant="info">Chưa có khóa học nào.</Alert>
        </div>
      ) : (
        <div className="mt-8 flex flex-col gap-5">
          {subjects.map((s) => (
            <CourseCard key={s.id} subject={s} />
          ))}
        </div>
      )}
    </div>
  );
}
