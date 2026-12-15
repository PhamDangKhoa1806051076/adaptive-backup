import { Link } from "react-router-dom";
import type { CourseOverview } from "../hooks/useLearnerOverview";
import { IconCheck } from "./Icons";
import { JOURNEY_STEPS, journeyLink, type JourneyKey } from "./journey";

type Tone = "done" | "active" | "todo";

const TONE: Record<Tone, string> = {
  done: "text-ok",
  active: "text-brand-ink",
  todo: "text-muted",
};
const DOT: Record<Tone, string> = {
  done: "bg-ok text-white",
  active: "bg-brand text-white",
  todo: "bg-brand-soft text-brand-ink",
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
      {/* Đường nối chạy qua tâm các mốc tròn: dọc trên điện thoại, ngang từ cỡ lg */}
      <ol className="mt-6 grid lg:grid-cols-5">
        {JOURNEY_STEPS.map((s) => {
          const Icon = s.icon;
          const { tone, text } = stepState(s.key, focus);
          return (
            <li
              key={s.key}
              className="relative pb-5 before:absolute before:bottom-0 before:left-[23px] before:top-12 before:w-0.5 before:bg-brand-bar last:pb-0 last:before:hidden lg:pb-0 lg:pr-4 lg:before:bottom-auto lg:before:left-12 lg:before:right-0 lg:before:top-[23px] lg:before:h-0.5 lg:before:w-auto"
            >
              <Link
                to={journeyLink(s.to, courseId)}
                title={s.hint}
                className="group flex items-center gap-4 text-[14px] leading-[22px] lg:block"
              >
                <span
                  className={`relative flex h-12 w-12 shrink-0 items-center justify-center rounded-full transition group-hover:scale-105 ${DOT[tone]}`}
                >
                  {tone === "done" ? <IconCheck size={22} /> : <Icon size={22} />}
                </span>
                <span className="block lg:mt-3">
                  <span className="block text-[16px] font-semibold leading-[25px] text-ink group-hover:text-brand-ink">
                    {s.label}
                  </span>
                  <span
                    className={`block font-medium ${TONE[tone]} ${
                      tone === "active" && text.endsWith("…") ? "animate-pulse" : ""
                    }`}
                  >
                    {text}
                  </span>
                </span>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
