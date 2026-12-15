import { Link } from "react-router-dom";
import type { CourseOverview } from "../hooks/useLearnerOverview";
import { JOURNEY_STEPS, journeyLink, type JourneyKey } from "./journey";

type Tone = "done" | "active" | "todo";

const TONE: Record<Tone, string> = {
  done: "border-ok text-ok",
  active: "border-brand text-brand-ink",
  todo: "border-brand-bar text-muted",
};

function stepState(key: JourneyKey, it: CourseOverview | undefined): { tone: Tone; text: string } {
  if (!it) return { tone: "todo", text: "Chưa có khóa học" };
  const totalLessons = it.course.units.reduce((n, u) => n + u.lessons.length, 0);
  const b = it.behavior;
  const m = it.mastery;
  switch (key) {
    case "hoc":
      return it.completedLessons > 0
        ? {
            tone: it.completedLessons >= totalLessons ? "done" : "active",
            text: `Xong ${it.completedLessons}/${totalLessons} bài`,
          }
        : { tone: "todo", text: "Chưa xong bài nào" };
    case "luyen-tap":
      return it.submittedSessions > 0
        ? { tone: "done", text: `Đã nộp ${it.submittedSessions} phiên` }
        : { tone: "todo", text: "Chưa nộp phiên nào" };
    case "hanh-vi":
      if (b?.pending) return { tone: "active", text: "AI đang phân tích…" };
      if (b?.state === "ready") return { tone: "done", text: `${b.insights.length} nhận xét của AI` };
      if (b?.state === "insufficient_data")
        return { tone: "todo", text: `Cần ${b.min_answers} câu (có ${b.answers_count})` };
      return { tone: "todo", text: "Chưa có nhận xét" };
    case "nang-luc":
      if (m?.pending) return { tone: "active", text: "AI đang đánh giá…" };
      if (m?.state === "ready")
        return { tone: "done", text: it.score !== null ? `Điểm ${it.score}/100` : "Đã đánh giá" };
      if (m?.state === "insufficient_data") return { tone: "todo", text: "Cần 5 câu mỗi kỹ năng" };
      return { tone: "todo", text: "Chưa đánh giá" };
    case "lo-trinh":
      return m?.state === "ready"
        ? { tone: "active", text: "Xem bước tiếp theo" }
        : { tone: "todo", text: "Cần đánh giá năng lực trước" };
  }
}

/** Tổng quan hành trình học với AI của khóa đang nêu bật trên Dashboard. */
export function JourneyOverview({ focus }: { focus: CourseOverview | undefined }) {
  const courseId = focus?.course.id;
  return (
    <section>
      <h2 className="text-[22px] font-semibold leading-[30px] text-ink">Hành trình học với AI</h2>
      <p className="text-[14px] leading-[22px] text-muted">
        {focus
          ? `${focus.course.title} · học, luyện tập, rồi để AI phân tích và gợi ý.`
          : "Học, luyện tập, rồi để AI phân tích và gợi ý."}
      </p>
      <ol className="mt-5 grid gap-x-4 gap-y-5 sm:grid-cols-3 lg:grid-cols-5">
        {JOURNEY_STEPS.map((s, i) => {
          const { tone, text } = stepState(s.key, focus);
          return (
            <li key={s.key}>
              <Link
                to={journeyLink(s.to, courseId)}
                title={s.hint}
                className={`group block h-full border-t-[3px] pt-3 text-[14px] leading-[22px] ${TONE[tone]}`}
              >
                <span className="block text-muted">Bước {i + 1}</span>
                <span className="block text-[16px] font-semibold leading-[25px] text-ink group-hover:text-brand-ink">
                  {s.label}
                </span>
                <span
                  className={`block font-medium ${tone === "active" && text.endsWith("…") ? "animate-pulse" : ""}`}
                >
                  {text}
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
