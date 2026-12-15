import { Link } from "react-router-dom";
import type { CourseOverview } from "../hooks/useLearnerOverview";
import { IconCheck } from "./Icons";
import { JOURNEY_STEPS, journeyLink, type JourneyKey } from "./journey";

type Tone = "done" | "active" | "todo";

const TONE: Record<Tone, string> = {
  done: "bg-[#E8F4EF] text-ok",
  active: "bg-brand-soft text-brand-ink",
  todo: "bg-page text-muted",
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
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-medium text-ink">Hành trình học với AI</h2>
          <p className="mt-1 text-[12px] text-muted">
            {focus
              ? `${focus.course.title} · học, luyện tập, rồi để AI phân tích và gợi ý.`
              : "Học, luyện tập, rồi để AI phân tích và gợi ý."}
          </p>
        </div>
      </div>
      <ol className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        {JOURNEY_STEPS.map((s, i) => {
          const Icon = s.icon;
          const { tone, text } = stepState(s.key, focus);
          return (
            <li key={s.key}>
              <Link
                to={journeyLink(s.to, courseId)}
                className="liquid-glass-card flex h-full flex-col rounded-[20px] px-4 py-4 transition hover:-translate-y-0.5 hover:border-brand/35"
              >
                <div className="flex items-center justify-between">
                  <span
                    className={`flex h-10 w-10 items-center justify-center rounded-[12px] ${TONE[tone]}`}
                  >
                    {tone === "done" ? <IconCheck size={18} /> : <Icon size={18} />}
                  </span>
                  <span className="text-[11px] text-faint">Bước {i + 1}</span>
                </div>
                <p className="mt-3 text-[14px] font-medium text-ink">{s.label}</p>
                <p className="mt-0.5 text-[11px] text-muted">{s.hint}</p>
                <p
                  className={`mt-3 w-fit rounded-full px-2.5 py-0.5 text-[11px] ${TONE[tone]} ${
                    tone === "active" && text.endsWith("…") ? "animate-pulse" : ""
                  }`}
                >
                  {text}
                </p>
              </Link>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
