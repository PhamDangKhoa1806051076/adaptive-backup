import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { flattenLessons, useCourseDetails, type LessonEntry } from "../api/content";
import { usePlan } from "../api/plan";
import { useTrackMatrix } from "../api/track";
import type { DayPart, PlanItemKind } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Avatar } from "../components/Avatar";
import { JourneyOverview } from "../components/JourneyOverview";
import { givenName } from "../components/names";
import { useLearnerOverview, type CourseOverview } from "../hooks/useLearnerOverview";
import {
  IconArrowRight,
  IconBook,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconCompass,
  IconPlay,
  IconRoute,
  IconTrend,
} from "../components/Icons";
import { BannerSparkles } from "../components/Sparkles";
import { shortName } from "../components/trackMeta";

const CARD_IMAGES = ["/images/lesson-1.jpg", "/images/lesson-2.jpg", "/images/lesson-3.jpg"];
const TAG_STYLES = [
  "bg-sky-soft text-sky",
  "bg-brand-soft text-brand-ink",
  "bg-pink-soft text-pink",
];
const PAGE_SIZE = 3;

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

/* ---------------- Định hướng (Tầng 1) ---------------- */

function OrientationCard() {
  const { data, isPending, error } = useTrackMatrix();
  if (error) return null;
  if (isPending || !data) return <div className="h-[132px] animate-pulse rounded-[22px] bg-white" />;
  const near = data.nodes.filter((n) => n.ring === "near").slice(0, 2);
  return (
    <Panel className="px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[12px] bg-brand-soft text-brand">
            <IconCompass size={20} />
          </span>
          <div className="min-w-0">
            <p className="eyebrow text-faint">Định hướng học tập</p>
            {data.has_selected_track ? (
              <p className="mt-1 text-[15px] font-medium text-ink">
                Đang theo: {data.track.title} · {data.summary.core_completed}/
                {data.summary.core_total} môn cốt lõi đã vững
              </p>
            ) : (
              <p className="mt-1 text-[15px] font-medium text-ink">
                Chưa chọn chuyên ngành hoặc vai trò hướng tới
              </p>
            )}
          </div>
        </div>
        <Link
          to="/dinh-huong"
          className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-page px-4 text-[13px] text-ink transition hover:bg-brand-soft"
        >
          {data.has_selected_track ? "Xem bản đồ" : "Chọn mục tiêu"} <IconArrowRight size={14} />
        </Link>
      </div>
      {data.has_selected_track && near.length > 0 && (
        <div className="mt-4 grid gap-2 sm:grid-cols-2">
          {near.map((n) => (
            <Link
              key={n.course_id}
              to={`/thu-vien?khoa=${n.course_id}`}
              className="flex items-center justify-between gap-3 rounded-[16px] border border-brand/40 bg-brand-soft px-4 py-3 transition hover:border-brand"
            >
              <span className="min-w-0">
                <span className="block text-[12px] font-semibold text-brand-ink">
                  {n.subject_code} · Học ngay
                </span>
                <span className="block truncate text-[13px] text-ink-2">{shortName(n)}</span>
              </span>
              <IconChevronRight size={16} className="shrink-0 text-brand-ink" />
            </Link>
          ))}
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Cột chính ---------------- */

function Banner({ firstLesson, started }: { firstLesson?: LessonEntry; started: boolean }) {
  return (
    <section className="relative overflow-hidden rounded-[26px] border border-white/30 bg-gradient-to-br from-[#8370f0] via-brand to-[#5a45d4] px-6 py-7 text-white shadow-[0_18px_40px_-16px_rgb(95_75_216/0.55)] sm:px-[26px] sm:py-[26px]">
      <BannerSparkles />
      <div className="relative">
        <p className="eyebrow text-[11px] text-white/90">Lộ trình học cá nhân hóa của bạn</p>
        <h1 className="mt-3 max-w-[440px] text-[28px] font-semibold leading-[1.18] tracking-[-0.02em] sm:text-[34px]">
          Biến kiến thức của bạn thành sự tự tin.
        </h1>
        <p className="mt-4 text-[14px] text-[#E7E1FF]">
          {firstLesson && started
            ? `Bài tiếp theo: ${firstLesson.title}`
            : "Bước nhỏ hôm nay. Kỹ năng vững ngày mai."}
        </p>
        {firstLesson ? (
          <Link
            to={`/bai-hoc/${firstLesson.lessonId}`}
            className="mt-6 inline-flex h-[42px] items-center gap-6 rounded-full bg-ink pl-[18px] pr-[6px] text-[13px] font-medium text-white transition hover:bg-black"
          >
            {started ? "Học tiếp" : "Bắt đầu học"}
            <span className="flex h-[30px] w-[30px] items-center justify-center rounded-full bg-white text-ink">
              <IconChevronRight size={16} />
            </span>
          </Link>
        ) : (
          <span className="mt-6 inline-flex h-[42px] items-center rounded-full bg-ink/60 px-[18px] text-[13px]">
            Chưa có khóa học
          </span>
        )}
      </div>
    </section>
  );
}

function StatCard({
  icon,
  tone,
  title,
  sub,
  to,
}: {
  icon: ReactNode;
  tone: string;
  title: string;
  sub: string;
  to: string;
}) {
  return (
    <Link
      to={to}
      className="liquid-glass-card flex items-center gap-4 rounded-[22px] px-3.5 py-4 transition hover:-translate-y-0.5 hover:border-brand/35"
    >
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] ${tone}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[16px] font-medium text-ink">{title}</p>
        <p className="mt-1.5 text-[12px] text-muted">{sub}</p>
      </div>
    </Link>
  );
}

function LessonCard({
  lesson,
  index,
  progress,
}: {
  lesson: LessonEntry;
  index: number;
  /** 0–100; 100 là đã hoàn thành */
  progress: number;
}) {
  return (
    <Link
      to={`/bai-hoc/${lesson.lessonId}`}
      className="liquid-glass-card group flex flex-col rounded-[22px] p-3.5 transition hover:-translate-y-0.5 hover:border-brand/35"
    >
      <div className="relative aspect-[214/128] overflow-hidden rounded-[14px] bg-brand-soft">
        <img
          src={CARD_IMAGES[index % CARD_IMAGES.length]}
          alt=""
          loading="lazy"
          className="h-full w-full object-fill transition duration-300 group-hover:scale-[1.03]"
        />
        {/* Nhãn video: đặt đúng vị trí nút tròn trong ảnh mẫu */}
        <span
          className="absolute right-[6.2%] top-[9.4%] flex aspect-square w-[15%] items-center justify-center rounded-full bg-white text-ink"
          title={lesson.hasVideo ? "Có video" : "Bài đọc"}
        >
          {lesson.hasVideo ? <IconPlay size={14} /> : <IconBook size={14} />}
        </span>
      </div>
      <span
        className={`eyebrow mt-3.5 w-fit max-w-full truncate rounded-full px-2.5 py-1 text-[9px] ${
          TAG_STYLES[index % TAG_STYLES.length]
        }`}
      >
        {lesson.unitTitle}
      </span>
      <p className="mt-3 line-clamp-2 min-h-[44px] text-[16px] font-medium leading-[1.4] text-ink">
        {lesson.title}
      </p>
      <span className="mt-3 h-[3px] overflow-hidden rounded-full bg-track" aria-hidden="true">
        <span
          className={`block h-full rounded-full ${progress >= 100 ? "bg-ok" : "bg-brand"}`}
          style={{ width: `${progress}%` }}
        />
      </span>
      <div className="mt-3 flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand-ink">
          {lesson.courseTitle.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] text-ink">{lesson.courseTitle}</p>
          <p className="text-[10px] text-muted">
            {lesson.estMinutes} phút{lesson.hasVideo ? " · Video" : ""}
            {progress >= 100 ? " · Đã xong" : progress > 0 ? ` · Đã xem ${progress}%` : ""}
          </p>
        </div>
      </div>
    </Link>
  );
}

function ContinueLearning({
  lessons,
  progress,
  isPending,
  failed,
}: {
  lessons: LessonEntry[];
  progress: Map<string, number>;
  isPending: boolean;
  failed: boolean;
}) {
  const [page, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(lessons.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const visible = lessons.slice(current * PAGE_SIZE, current * PAGE_SIZE + PAGE_SIZE);

  return (
    <section>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className="text-[22px] font-medium text-ink">Tiếp tục học</h2>
          <p className="mt-1 text-[12px] text-muted">
            Bài chưa xong được xếp lên trước, theo thứ tự trong khóa.
          </p>
        </div>
        <div className="flex gap-2.5">
          <button
            type="button"
            aria-label="Trang trước"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-white text-brand-ink disabled:text-faint"
          >
            <IconChevronLeft size={16} />
          </button>
          <button
            type="button"
            aria-label="Trang sau"
            disabled={current >= pageCount - 1}
            onClick={() => setPage(current + 1)}
            className="flex h-8 w-8 items-center justify-center rounded-full bg-brand text-white disabled:bg-white disabled:text-faint"
          >
            <IconChevronRight size={16} />
          </button>
        </div>
      </div>
      <div className="mt-5 grid gap-6 md:grid-cols-3">
        {isPending &&
          Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-[290px] animate-pulse rounded-[20px] bg-white" />
          ))}
        {!isPending &&
          visible.map((l, i) => (
            <LessonCard
              key={l.lessonId}
              lesson={l}
              index={current * PAGE_SIZE + i}
              progress={progress.get(l.lessonCode) ?? 0}
            />
          ))}
      </div>
      {!isPending && lessons.length === 0 && (
        <Panel className="px-6 py-8 text-center text-[14px] text-muted">
          {failed ? "Không tải được danh sách bài học." : "Chưa có bài học nào."}
        </Panel>
      )}
    </section>
  );
}

const PLAN_KIND_LABEL: Record<PlanItemKind, string> = {
  new_lesson: "Bài mới",
  review: "Ôn lại",
  practice: "Luyện tập",
  unit_test: "Kiểm tra",
  mock: "Thi thử",
};

/** Việc của ngày gần nhất trong lộ trình AI (trang /lo-trinh có đầy đủ). */
function LearningPathTable({ courseId }: { courseId: number | undefined }) {
  const plan = usePlan(courseId);
  const day = plan.data?.state === "ready" ? plan.data.days[0] : undefined;
  const link = courseId !== undefined ? `/lo-trinh?khoa=${courseId}` : "/lo-trinh";
  return (
    <section>
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-[22px] font-medium text-ink">Lộ trình của bạn</h2>
        <Link to={link} className="text-[14px] text-brand-ink hover:text-brand-deep">
          Xem toàn bộ lộ trình
        </Link>
      </div>
      <Panel className="mt-4 px-[22px] py-5">
        <div className="grid grid-cols-[1.6fr_0.8fr_0.8fr_16px] gap-4 border-b border-line pb-2.5 text-[10px] font-medium uppercase tracking-[0.04em] text-muted">
          <span>Hoạt động</span>
          <span>Loại</span>
          <span>Trạng thái</span>
          <span />
        </div>
        {day && day.items.length > 0 ? (
          <ul>
            {day.items.slice(0, 4).map((item) => (
              <li key={item.id}>
                <Link
                  to={link}
                  className="grid grid-cols-[1.6fr_0.8fr_0.8fr_16px] items-center gap-4 border-b border-line py-3 text-[14px] last:border-0"
                >
                  <span className="min-w-0 truncate text-ink">
                    {item.kind === "practice"
                      ? (item.skill_name ?? "Kỹ năng")
                      : (item.lesson_title ?? "Bài học")}
                    <span className="ml-2 text-[12px] text-muted">{item.minutes} phút</span>
                  </span>
                  <span className="text-[12px] text-muted">{PLAN_KIND_LABEL[item.kind]}</span>
                  <span
                    className={`text-[12px] ${item.status === "done" ? "text-ok" : "text-muted"}`}
                  >
                    {item.status === "done"
                      ? "Xong"
                      : item.status === "skipped"
                        ? "Bỏ qua"
                        : "Chưa làm"}
                  </span>
                  <IconChevronRight size={14} />
                </Link>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex items-center gap-4 py-6">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
              <IconRoute size={18} />
            </span>
            <div>
              <p className="text-[14px] font-medium text-ink">
                {plan.data?.pending ? "AI đang lập lộ trình…" : "Chưa có lộ trình"}
              </p>
              <p className="mt-0.5 text-[12px] text-muted">
                {plan.data?.pending
                  ? "Lộ trình sẽ hiện ở đây khi AI xếp xong."
                  : "Mở trang Lộ trình học để đặt mục tiêu và để AI lập lộ trình cho bạn."}
              </p>
            </div>
          </div>
        )}
      </Panel>
    </section>
  );
}

/* ---------------- Cột phải ---------------- */

const DAY_PARTS: { key: DayPart; label: string }[] = [
  { key: "sang", label: "Sáng" },
  { key: "chieu", label: "Chiều" },
  { key: "toi", label: "Tối" },
  { key: "khuya", label: "Khuya" },
];

/** Nhịp học: số câu làm theo buổi trong 30 ngày, số phút học 7 ngày (từ hồ sơ người học). */
function LearningRhythm({ focus, minutes7d }: { focus?: CourseOverview; minutes7d: number }) {
  const parts = focus?.profile?.behavior.time_of_day ?? {};
  const counts = DAY_PARTS.map((d) => parts[d.key] ?? 0);
  const max = Math.max(...counts);
  const top = max > 0 ? DAY_PARTS[counts.indexOf(max)].label.toLowerCase() : null;
  return (
    <div className="liquid-glass-surface rounded-[18px] px-4 pb-3.5 pt-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-medium text-ink">Nhịp học</h3>
        <span className="text-[12px] text-brand-ink">{minutes7d} phút / 7 ngày</span>
      </div>
      <div className="relative mt-4 h-[96px]">
        {max === 0 ? (
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="px-2 text-[12px] text-muted">Chưa có dữ liệu</span>
          </span>
        ) : (
          <div className="grid h-full grid-cols-4 items-end gap-3">
            {DAY_PARTS.map((d, i) => (
              <div key={d.key} className="flex h-full flex-col items-center justify-end gap-1">
                <span className="text-[10px] text-muted">{counts[i]}</span>
                <span
                  className={`w-full max-w-[34px] rounded-t-[6px] ${
                    counts[i] === max ? "bg-brand" : "bg-brand-bar"
                  }`}
                  style={{ height: `${Math.max(4, (counts[i] / max) * 64)}px` }}
                />
              </div>
            ))}
          </div>
        )}
      </div>
      <div className="mt-1.5 grid grid-cols-4 text-center text-[10px] text-muted">
        {DAY_PARTS.map((d) => (
          <span key={d.key}>{d.label}</span>
        ))}
      </div>
      <p className="mt-3 text-[10px] text-muted">Số câu đã làm theo buổi · 30 ngày</p>
      <p className="mt-0.5 text-[10px] text-brand-ink">
        {top ? `Bạn hay làm bài vào buổi ${top}.` : "Làm vài phiên luyện tập để thấy nhịp học."}
      </p>
    </div>
  );
}

function CompetencyPrediction({ items }: { items: CourseOverview[] }) {
  const pending = items.some((it) => it.mastery?.pending);
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="text-[20px] font-medium text-ink">Dự đoán năng lực</h3>
        <Link to="/nang-luc" className="text-[12px] text-brand-ink hover:text-brand-deep">
          Chi tiết
        </Link>
      </div>
      <p className="mt-1 text-[13px] text-muted">% câu đúng AI dự đoán cho phiên tới.</p>
      <div className="mt-4 space-y-4">
        {items.length === 0 && <p className="text-[12px] text-faint">—</p>}
        {items.map((it) => {
          const p = it.mastery?.state === "ready" ? it.mastery.prediction : null;
          const open = p && p.actual_percent === null ? p : null;
          return (
            <Link
              key={it.course.id}
              to={`/nang-luc?khoa=${it.course.id}`}
              className="block rounded-[10px] transition hover:bg-page"
            >
              <div className="flex justify-between text-[12px]">
                <span className="truncate pr-3 text-ink">{it.course.title}</span>
                {open ? (
                  <span className="whitespace-nowrap font-medium text-brand-ink">
                    {open.low}–{open.high}%
                  </span>
                ) : (
                  <span className="whitespace-nowrap text-faint">
                    {it.mastery?.pending ? "đang tính…" : "— → —"}
                  </span>
                )}
              </div>
              <span className="relative mt-2 block h-[5px] rounded-full bg-track">
                {open && (
                  <span
                    className="absolute inset-y-0 rounded-full bg-brand"
                    style={{ left: `${open.low}%`, width: `${Math.max(2, open.high - open.low)}%` }}
                  />
                )}
                {it.score !== null && (
                  <span
                    title={`Điểm năng lực ${it.score}`}
                    className="absolute -top-[3px] h-[11px] w-[3px] rounded-full bg-ink"
                    style={{ left: `calc(${it.score}% - 1px)` }}
                  />
                )}
              </span>
            </Link>
          );
        })}
      </div>
      <p className="mt-6 text-[10px] text-muted">
        {pending
          ? "AI đang cập nhật dự đoán từ phiên vừa nộp…"
          : items.some((it) => it.score !== null)
            ? "Vạch tím: khoảng dự đoán · vạch đen: điểm năng lực hiện tại."
            : "Nộp một phiên luyện tập để AI dự đoán."}
      </p>
    </div>
  );
}

const LEVEL_LABEL: Record<string, string> = {
  attempted: "mới làm",
  familiar: "làm quen",
  proficient: "khá",
};

function SmallStep({ focus }: { focus?: CourseOverview }) {
  const skill = focus?.weakestSkill ?? null;
  const tip =
    focus?.behavior?.state === "ready"
      ? (focus.behavior.insights.find((i) => i.suggestion)?.suggestion ?? null)
      : null;
  return (
    <div className="liquid-glass-banner rounded-[18px] px-4 pb-3.5 pt-5">
      <p className="text-[14px] font-medium text-ink">Một bước nhỏ. Một kỹ năng vững hơn.</p>
      <p className="mt-2 text-[11px] leading-relaxed text-muted">
        {skill
          ? `AI đánh giá "${skill.name}" đang ở mức ${LEVEL_LABEL[skill.level] ?? skill.level}. Luyện thêm kỹ năng này trước.`
          : "Học một bài rồi luyện tập để nhận gợi ý cho riêng bạn."}
      </p>
      {tip && <p className="mt-2 text-[11px] leading-relaxed text-ink-2">Gợi ý từ AI: {tip}</p>}
      <Link
        to={
          skill && focus
            ? `/luyen-tap?khoa=${focus.course.id}&ky-nang=${skill.skill_id}`
            : focus
              ? `/luyen-tap?khoa=${focus.course.id}`
              : "/luyen-tap"
        }
        className="mt-3 flex h-[30px] w-full items-center justify-between rounded-full bg-white px-4 text-[11px] text-brand-ink transition hover:bg-brand-soft"
      >
        <span className="flex-1 truncate text-center">
          {skill ? `Luyện ${skill.name} 10 phút` : "Bắt đầu luyện 10 phút"}
        </span>
        <IconArrowRight size={14} />
      </Link>
    </div>
  );
}

function YourLearning({
  name,
  overview,
}: {
  name: string;
  overview: ReturnType<typeof useLearnerOverview>;
}) {
  const { focus, items, overallScore, activeDays7d, studyMinutes7d } = overview;
  return (
    <Panel className="px-[22px] pb-5 pt-6">
      <h2 className="text-[20px] font-medium text-ink">Việc học của bạn</h2>

      <div className="relative mx-auto mt-5 h-[150px] w-[150px]">
        <svg viewBox="0 0 150 150" className="absolute inset-0 -rotate-90" aria-hidden="true">
          <circle cx="75" cy="75" r="72" fill="none" stroke="#E9E5F7" strokeWidth="2" />
          {overallScore !== null && (
            <circle
              cx="75"
              cy="75"
              r="72"
              fill="none"
              stroke="var(--color-brand)"
              strokeWidth="3"
              strokeLinecap="round"
              strokeDasharray={`${(overallScore / 100) * 452.4} 452.4`}
            />
          )}
        </svg>
        <Avatar name={name} size={118} className="absolute left-4 top-4" />
        <span
          title="Điểm năng lực trung bình"
          className="absolute -right-6 top-3 rounded-full bg-brand px-2 py-1 text-[10px] font-medium text-white"
        >
          {overallScore === null ? "—" : overallScore}%
        </span>
      </div>

      <p className="mt-6 text-center text-[20px] font-medium text-ink">
        Chào mừng trở lại, {givenName(name)}
      </p>
      <p className="mt-2 text-center text-[12px] text-muted">
        {focus?.score != null
          ? `Năng lực ${focus.course.title}: ${focus.score}/100`
          : "Chưa có đánh giá năng lực."}
      </p>

      <div className="mt-7 flex items-center justify-between">
        <span className="text-[11px] text-muted">{activeDays7d} / 7 ngày học tuần này</span>
        <span className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <span
              key={i}
              className={`h-[3px] w-3.5 rounded-full ${i < activeDays7d ? "bg-brand" : "bg-[#E4E1EC]"}`}
            />
          ))}
        </span>
      </div>

      <div className="mt-5">
        <LearningRhythm focus={focus} minutes7d={studyMinutes7d} />
      </div>
      <div className="mt-9">
        <CompetencyPrediction items={items} />
      </div>
      <div className="mt-5">
        <SmallStep focus={focus} />
      </div>
    </Panel>
  );
}

/* ---------------- Trang ---------------- */

export function DashboardPage() {
  const { user } = useAuth();
  const { data: courses, isPending, error } = useCourseDetails();
  const overview = useLearnerOverview(courses);
  const { items, focus, overallScore, completedLessons, activeDays7d } = overview;

  // Tiến độ từng bài (theo mã bài) từ hồ sơ người học của mọi khóa
  const progress = useMemo(() => {
    const map = new Map<string, number>();
    for (const it of items) {
      for (const l of it.profile?.lessons ?? []) {
        map.set(l.lesson, l.state === "completed" ? 100 : Math.min(99, l.watched_percent ?? 0));
      }
    }
    return map;
  }, [items]);
  const lessons = useMemo(() => {
    // Khóa đang nêu bật lên đầu, rồi khóa đã có hoạt động, rồi khóa chưa học
    const rank = (courseId: number) => {
      if (courseId === focus?.course.id) return 0;
      const it = items.find((x) => x.course.id === courseId);
      return it?.profile?.activity.last_active ? 1 : 2;
    };
    const all = flattenLessons(courses)
      .map((l, i) => ({ l, i }))
      .sort((a, b) => rank(a.l.courseId) - rank(b.l.courseId) || a.i - b.i)
      .map((x) => x.l);
    // Bài chưa xong lên trước, giữ nguyên thứ tự trong khóa
    return [
      ...all.filter((l) => (progress.get(l.lessonCode) ?? 0) < 100),
      ...all.filter((l) => (progress.get(l.lessonCode) ?? 0) >= 100),
    ];
  }, [courses, progress, focus, items]);
  const started = [...progress.values()].some((v) => v > 0);
  const scoreSub =
    overallScore === null
      ? "Điểm năng lực · nộp một phiên để AI đánh giá"
      : `Điểm năng lực · TB ${items.reduce((n, it) => n + it.assessedSkills, 0)} kỹ năng`;

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_362px]">
      <div className="min-w-0 space-y-6">
        <Banner firstLesson={lessons[0]} started={started} />
        <div className="grid gap-6 md:grid-cols-3">
          <StatCard
            to={focus ? `/nang-luc?khoa=${focus.course.id}` : "/nang-luc"}
            tone="bg-brand-soft text-brand"
            icon={<IconTrend size={22} />}
            title={`${overallScore ?? "—"} / 100`}
            sub={overview.aiPending ? "Điểm năng lực · AI đang cập nhật…" : scoreSub}
          />
          <StatCard
            to="/thu-vien"
            tone="bg-pink-soft text-pink"
            icon={<IconRoute size={22} />}
            title={`${completedLessons} / ${lessons.length || "—"} bài học`}
            sub="Đã hoàn thành"
          />
          <StatCard
            to={focus ? `/hanh-vi?khoa=${focus.course.id}` : "/hanh-vi"}
            tone="bg-sky-soft text-sky"
            icon={<IconClock size={22} />}
            title={`${activeDays7d} / 7 ngày`}
            sub="Số ngày có học trong tuần qua"
          />
        </div>
        <OrientationCard />
        <ContinueLearning
          lessons={lessons}
          progress={progress}
          isPending={isPending}
          failed={Boolean(error)}
        />
        <JourneyOverview focus={focus} />
        <LearningPathTable courseId={focus?.course.id} />
      </div>
      <div className="min-w-0">
        <YourLearning name={user?.full_name ?? ""} overview={overview} />
      </div>
    </div>
  );
}
