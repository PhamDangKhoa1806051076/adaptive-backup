import { useState } from "react";
import { Link } from "react-router-dom";
import type {
  CourseDetailOut,
  QuestionOut,
  SessionOut,
  SessionSummaryOut,
} from "../api/types";
import { AiAfterSession } from "./AiAfterSession";
import { IconChevronLeft } from "./Icons";
import { PassageBlock } from "./PassageBlock";
import { QuestionText } from "./QuestionText";
import {
  DIFFICULTY_LABEL,
  SESSION_END_BADGE,
  describeSession,
  formatDurationSec,
} from "./practiceMeta";

function MetricTile({ value, label }: { value: string; label: string }) {
  return (
    <div className="liquid-glass-surface rounded-[18px] px-4 py-3.5">
      <p className="text-[22px] font-semibold text-ink">{value}</p>
      <p className="mt-1 text-[12px] text-muted">{label}</p>
    </div>
  );
}

function QuestionReviewCard({
  question,
  defaultExpanded,
}: {
  question: QuestionOut;
  defaultExpanded: boolean;
}) {
  const [expanded, setExpanded] = useState(defaultExpanded);
  const res = question.result;
  const pickedOption = res
    ? res.options.find((o) => o.id === res.selected_option_id) ?? null
    : null;
  const correctOption = res
    ? res.options.find((o) => o.id === res.correct_option_id) ?? null
    : null;

  let badge = { label: "Chưa trả lời", className: "bg-page text-muted" };
  if (res) {
    if (res.is_correct) {
      badge = { label: "Đúng", className: "bg-[#E8F4EF] text-ok" };
    } else if (res.selected_option_id === null) {
      badge = { label: "Bỏ qua", className: "bg-[#FCF1EB] text-warn" };
    } else {
      badge = { label: "Chưa đúng", className: "bg-[#FCF1EB] text-warn" };
    }
  }

  return (
    <article className="liquid-glass-surface rounded-[18px] px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[14px] font-medium text-ink">Câu {question.position}</span>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}>
            {badge.label}
          </span>
          {res?.is_rapid_guess && (
            <span className="rounded-full bg-[#FCF1EB] px-2.5 py-0.5 text-[11px] text-warn">
              Trả lời quá nhanh
            </span>
          )}
        </div>
        <span className="rounded-full bg-page px-2.5 py-0.5 text-[11px] text-muted">
          {DIFFICULTY_LABEL[question.difficulty] ?? `Mức ${question.difficulty}`}
        </span>
      </div>

      {question.passage && <PassageBlock content={question.passage} className="mt-3" />}

      <QuestionText
        content={question.content}
        className="mt-2.5 text-[15px] leading-relaxed text-ink"
      />

      {res && (
        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-3 text-[13px]">
          <div className="flex flex-wrap gap-x-4 gap-y-1">
            <span className={res.is_correct ? "text-ok" : "text-warn"}>
              Bạn chọn:{" "}
              {pickedOption ? `${pickedOption.label}. ${pickedOption.content}` : "Bỏ qua câu"}
            </span>
            {!res.is_correct && correctOption && (
              <span className="text-ok">
                Đáp án đúng: {correctOption.label}. {correctOption.content}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            className="text-[12px] font-medium text-brand-ink hover:underline"
          >
            {expanded ? "Thu gọn lời giải" : "Xem lời giải"}
          </button>
        </div>
      )}

      {res && expanded && (
        <div className="mt-3 space-y-3 border-t border-line pt-3">
          <div className="rounded-[12px] bg-page px-4 py-3 text-[13px] leading-relaxed text-ink-2 whitespace-pre-line">
            <span className="font-medium text-ink">Lời giải: </span>
            {res.explanation}
          </div>
          <ul className="space-y-1.5 text-[13px] leading-relaxed">
            {res.options.map((o) => {
              const isPicked = res.selected_option_id === o.id;
              const tone = o.is_correct
                ? "text-ok"
                : isPicked
                  ? "text-warn"
                  : "text-ink-2";
              return (
                <li key={o.id} className={tone}>
                  <span className="font-medium">
                    {o.label}. {o.content}
                  </span>{" "}
                  — <span className="text-muted">{o.rationale}</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </article>
  );
}

/**
 * Màn hình Tổng kết & Xem lại sau khi phiên làm bài đã đóng (nộp, dừng, hoặc hết hạn).
 */
export function SessionSummaryReview({
  session,
  summary,
  course,
}: {
  session: SessionOut;
  summary: SessionSummaryOut | null;
  course: CourseDetailOut | undefined;
}) {
  const [filter, setFilter] = useState<"all" | "wrong">("all");
  const info = describeSession(session, course);
  const endReason = summary?.end_reason ?? session.end_reason ?? "submitted";
  const badge = SESSION_END_BADGE[endReason] ?? SESSION_END_BADGE.submitted;

  const total = summary?.total ?? session.total;
  const answered = summary?.answered ?? session.answered;
  const correct = summary?.correct ?? session.correct;
  const activeSec = summary?.active_sec ?? session.active_sec;
  const rapidGuesses =
    summary?.rapid_guesses ??
    session.questions.filter((q) => q.result?.is_rapid_guess).length;
  const percent = summary?.percent ?? (total ? Math.round((100 * correct) / total) : 0);

  const wrongOrUnanswered = session.questions.filter((q) => !q.result?.is_correct);
  const visibleQuestions = filter === "wrong" ? wrongOrUnanswered : session.questions;

  return (
    <div className="mx-auto max-w-[1000px] space-y-6">
      <Link
        to={`/luyen-tap?khoa=${session.course_id}`}
        className="inline-flex items-center gap-1.5 text-[13px] text-muted hover:text-ink"
      >
        <IconChevronLeft size={16} /> Quay lại Luyện tập
      </Link>

      <section className="liquid-glass-card rounded-[24px] px-6 py-6 sm:px-7">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <span className={`inline-block rounded-full px-3 py-1 text-[11px] font-medium ${badge.className}`}>
              {badge.label}
            </span>
            <h1 className="mt-2.5 text-[22px] font-medium text-ink">
              Tổng kết · {info.title}
            </h1>
            <p className="mt-1 text-[13px] text-muted">
              {course ? `${course.title} · ` : ""}
              Phiên đã được lưu. AI tự phân tích nền, kết quả ở khung bên dưới.
            </p>
          </div>
          <div className="flex flex-wrap gap-2.5">
            {session.lesson_id && (
              <Link
                to={`/bai-hoc/${session.lesson_id}`}
                className="inline-flex h-[40px] items-center rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page"
              >
                Về bài học
              </Link>
            )}
            <Link
              to={`/luyen-tap?khoa=${session.course_id}`}
              className="inline-flex h-[40px] items-center rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page"
            >
              Luyện phiên mới
            </Link>
            <Link
              to={`/nang-luc?khoa=${session.course_id}`}
              className="inline-flex h-[40px] items-center rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page"
            >
              Xem năng lực
            </Link>
            <Link
              to={`/hanh-vi?khoa=${session.course_id}`}
              className="inline-flex h-[40px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black"
            >
              Xem phân tích hành vi
            </Link>
          </div>
        </div>

        <div className="mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MetricTile value={`${percent}%`} label="tỉ lệ đúng" />
          <MetricTile
            value={`${correct} / ${total}`}
            label={`câu đúng (đã trả lời ${answered})`}
          />
          <MetricTile value={formatDurationSec(activeSec)} label="thời gian tập trung" />
          <MetricTile value={`${rapidGuesses} câu`} label="trả lời quá nhanh" />
        </div>
      </section>

      <AiAfterSession
        courseId={session.course_id}
        submitted={endReason === "submitted"}
        finishedAt={session.finished_at}
      />

      <section className="liquid-glass-card rounded-[24px] px-6 py-6 sm:px-7">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-[20px] font-medium text-ink">Xem lại từng câu</h2>
          <div className="flex gap-2" role="tablist" aria-label="Lọc câu hỏi">
            <button
              type="button"
              role="tab"
              aria-selected={filter === "all"}
              onClick={() => setFilter("all")}
              className={`h-[34px] rounded-full px-3.5 text-[12px] transition ${
                filter === "all"
                  ? "bg-ink font-medium text-white"
                  : "bg-page text-ink hover:bg-brand-soft"
              }`}
            >
              Tất cả ({session.questions.length})
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={filter === "wrong"}
              onClick={() => setFilter("wrong")}
              className={`h-[34px] rounded-full px-3.5 text-[12px] transition ${
                filter === "wrong"
                  ? "bg-ink font-medium text-white"
                  : "bg-page text-ink hover:bg-brand-soft"
              }`}
            >
              Câu sai &amp; bỏ qua ({wrongOrUnanswered.length})
            </button>
          </div>
        </div>

        {visibleQuestions.length === 0 ? (
          <p className="mt-5 rounded-[16px] bg-page px-4 py-6 text-center text-[13px] text-muted">
            Bạn đã trả lời đúng toàn bộ câu hỏi trong phiên này.
          </p>
        ) : (
          <div className="mt-5 space-y-3.5">
            {visibleQuestions.map((q) => (
              <QuestionReviewCard
                key={q.id}
                question={q}
                defaultExpanded={!q.result?.is_correct}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
