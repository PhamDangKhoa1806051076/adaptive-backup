import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { flattenLessons, useCourseDetails, type LessonEntry } from "../api/content";
import { usePlan } from "../api/plan";
import { useTrackMatrix } from "../api/track";
import type { DayPart, PlanItemKind } from "../api/types";
import { useAuth } from "../auth/useAuth";
import {
  IconCheck,
  IconChevronLeft,
  IconChevronRight,
  IconCompass,
  Sparkle,
} from "../components/Icons";
import { JourneyOverview } from "../components/JourneyOverview";
import { givenName } from "../components/names";
import { shortName } from "../components/trackMeta";
import { useLearnerOverview, type CourseOverview } from "../hooks/useLearnerOverview";

const CARD_IMAGES = ["/images/lesson-1.jpg", "/images/lesson-2.jpg", "/images/lesson-3.jpg"];
const PAGE_SIZE = 3;

const H2 = "text-[22px] font-semibold leading-[30px] text-ink";
const H3 = "text-[16px] font-semibold leading-[26px] text-ink";
const SMALL = "text-[14px] leading-[22px]";
const LINK = `${SMALL} shrink-0 font-medium text-brand-ink underline-offset-4 hover:underline`;

/* ---------------- Cột chính ---------------- */

/** Lời chào và bài nên học tiếp, vùng nổi bật nhất trang. */
function Hero({
  name,
  lesson,
  started,
  isPending,
}: {
  name: string;
  lesson: LessonEntry | undefined;
  started: boolean;
  isPending: boolean;
}) {
  return (
    <section className="relative overflow-hidden rounded-[24px] bg-brand-ink px-6 py-7 text-white sm:px-9 sm:py-9">
      <div aria-hidden="true" className="pointer-events-none absolute inset-0 text-[#6a56e2]">
        <Sparkle size={250} className="absolute -right-10 -top-14" />
        <Sparkle size={84} className="absolute bottom-6 right-[24%] hidden sm:block" />
      </div>
      <div className="relative">
        <h1 className="text-balance text-[28px] font-semibold leading-[38px] tracking-[-0.01em] sm:text-[34px] sm:leading-[44px]">
          Chào mừng trở lại, {name}
        </h1>
        <p className="mt-1 text-[16px] leading-[26px] text-white/90">
          Biến kiến thức của bạn thành sự tự tin.
        </p>
        {isPending ? (
          <div className="mt-8 h-[80px] max-w-[420px] animate-pulse rounded-[12px] bg-white/15" />
        ) : (
          lesson && (
            <div className="mt-8 max-w-[560px]">
              <p className={`${SMALL} text-white/90`}>{started ? "Bài tiếp theo" : "Bài đầu tiên"}</p>
              <p className="mt-0.5 text-pretty text-[20px] font-semibold leading-[29px]">
                {lesson.title}
              </p>
              <p className={`${SMALL} mt-0.5 text-white/90`}>
                {lesson.courseTitle} · {lesson.estMinutes} phút
              </p>
              <Link
                to={`/bai-hoc/${lesson.lessonId}`}
                className="mt-5 inline-flex h-12 items-center justify-center rounded-full bg-white px-7 text-[15px] font-semibold text-brand-ink transition hover:bg-brand-soft focus-visible:outline-white"
              >
                {started ? "Học tiếp" : "Bắt đầu học"}
              </Link>
            </div>
          )
        )}
      </div>
    </section>
  );
}

/** Ba số liệu, mỗi số một hình riêng: vòng điểm, thanh tiến độ, bảy chấm ngày. */
function Stats({
  score,
  scoreLabel,
  done,
  total,
  days,
  courseId,
}: {
  score: number | null;
  scoreLabel: string;
  done: number;
  total: number;
  days: number;
  courseId: number | undefined;
}) {
  const q = courseId !== undefined ? `?khoa=${courseId}` : "";
  const value =
    "block whitespace-nowrap text-[18px] font-semibold leading-[26px] text-ink transition group-hover:text-brand-ink";
  const round = 2 * Math.PI * 37;
  return (
    <div className="grid gap-x-12 gap-y-6 sm:grid-cols-[1.15fr_1fr] sm:items-center">
      <Link to={`/nang-luc${q}`} className="group flex items-center gap-5">
        <span className="relative h-[88px] w-[88px] shrink-0">
          <svg viewBox="0 0 88 88" className="-rotate-90" aria-hidden="true">
            <circle cx="44" cy="44" r="37" fill="none" strokeWidth="8" className="stroke-brand-soft" />
            {score !== null && (
              <circle
                cx="44"
                cy="44"
                r="37"
                fill="none"
                strokeWidth="8"
                strokeLinecap="round"
                strokeDasharray={`${(score / 100) * round} ${round}`}
                className="stroke-brand"
              />
            )}
          </svg>
          <span className="absolute inset-0 flex items-center justify-center text-[26px] font-semibold text-ink">
            {score ?? "—"}
          </span>
        </span>
        <span>
          <span className={value}>Điểm năng lực</span>
          <span className={`${SMALL} block text-muted`}>{scoreLabel}</span>
        </span>
      </Link>
      <div className="space-y-4">
        <Link to="/thu-vien" className="group block">
          <span className="flex items-baseline justify-between gap-3">
            <span className={value}>
              {done}/{total || "—"} bài
            </span>
            <span className={`${SMALL} text-muted`}>Đã hoàn thành</span>
          </span>
          <span className="mt-1.5 block h-2 overflow-hidden rounded-full bg-brand-soft" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-brand"
              style={{ width: `${total ? (done / total) * 100 : 0}%` }}
            />
          </span>
        </Link>
        <Link to={`/hanh-vi${q}`} className="group block">
          <span className="flex items-baseline justify-between gap-3">
            <span className={value}>{days}/7 ngày</span>
            <span className={`${SMALL} text-muted`}>Có học tuần qua</span>
          </span>
          <span className="mt-1.5 flex justify-between" aria-hidden="true">
            {Array.from({ length: 7 }, (_, i) => (
              <span
                key={i}
                className={`h-3 w-3 rounded-full ${i < days ? "bg-brand" : "bg-brand-soft"}`}
              />
            ))}
          </span>
        </Link>
      </div>
    </div>
  );
}

/** Định hướng (Tầng 1) */
function Orientation() {
  const { data, isPending, error } = useTrackMatrix();
  if (error) return null;
  if (isPending || !data) return <div className="h-[82px] animate-pulse rounded-[20px] bg-page" />;
  const near = data.nodes.filter((n) => n.ring === "near").slice(0, 2);
  return (
    <section className="flex gap-4 rounded-[20px] bg-sky-soft px-5 py-5 sm:px-6">
      <span className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-full bg-white text-sky sm:flex">
        <IconCompass size={22} />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
          <div className="min-w-0">
            <h2 className={`${SMALL} text-ink-2`}>Định hướng học tập</h2>
            <p className="text-[16px] font-medium leading-[26px] text-ink">
              {data.has_selected_track
                ? `Đang theo: ${data.track.title} · ${data.summary.core_completed}/${data.summary.core_total} môn cốt lõi đã vững`
                : "Chưa chọn chuyên ngành hoặc vai trò hướng tới"}
            </p>
          </div>
          <Link to="/dinh-huong" className={LINK}>
            {data.has_selected_track ? "Xem bản đồ" : "Chọn mục tiêu"}
          </Link>
        </div>
        {data.has_selected_track && near.length > 0 && (
          <ul className="mt-3 grid gap-x-8 gap-y-1 sm:grid-cols-2">
            {near.map((n) => (
              <li key={n.course_id} className="min-w-0">
                <Link to={`/thu-vien?khoa=${n.course_id}`} className="group block py-1">
                  <span className={`${SMALL} block font-medium text-brand-ink group-hover:underline`}>
                    Học ngay {n.subject_code}
                  </span>
                  <span className="block truncate">{shortName(n)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
}

function LessonItem({
  lesson,
  index,
  progress,
  big,
}: {
  lesson: LessonEntry;
  index: number;
  /** bài đầu mỗi lượt: ảnh lớn bên trái, hai bài sau xếp dọc bên phải */
  big: boolean;
  /** 0–100; 100 là đã hoàn thành */
  progress: number;
}) {
  return (
    <Link
      to={`/bai-hoc/${lesson.lessonId}`}
      className={`group ${
        big ? "block md:row-span-2" : "grid grid-cols-[120px_minmax(0,1fr)] items-center gap-4"
      }`}
    >
      {/* Phóng ảnh từ mép trái để cắt nút trái tim vẽ sẵn ở góc phải ảnh mẫu */}
      <div className={`aspect-[214/128] overflow-hidden bg-brand-soft ${big ? "rounded-[20px]" : "rounded-[14px]"}`}>
        <img
          src={CARD_IMAGES[index % CARD_IMAGES.length]}
          alt=""
          loading="lazy"
          className="h-full w-full origin-left scale-[1.34] object-fill"
        />
      </div>
      <div className={`min-w-0 ${big ? "mt-3" : ""}`}>
        <p className={`line-clamp-3 font-semibold text-ink group-hover:text-brand-ink ${
            big ? "text-[18px] leading-[27px]" : "text-[16px] leading-[25px]"
          }`}>
          {lesson.title}
        </p>
        <p className={`${SMALL} mt-1 truncate text-muted`} title={lesson.unitTitle}>
          {lesson.unitTitle}
        </p>
        <p className={`${SMALL} text-muted`}>
          {lesson.estMinutes} phút{lesson.hasVideo ? " · Video" : ""}
          {progress >= 100 ? " · Đã xong" : progress > 0 ? ` · Đã xem ${progress}%` : ""}
        </p>
        {progress > 0 && (
          <span className="mt-2 block h-[5px] overflow-hidden rounded-full bg-brand-soft" aria-hidden="true">
            <span
              className={`block h-full ${progress >= 100 ? "bg-ok" : "bg-brand"}`}
              style={{ width: `${progress}%` }}
            />
          </span>
        )}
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
  const arrow =
    "flex h-10 w-10 items-center justify-center rounded-full text-brand-ink transition hover:bg-brand-soft disabled:text-faint/60 disabled:hover:bg-transparent";

  return (
    <section>
      <div className="flex items-end justify-between gap-4">
        <div>
          <h2 className={H2}>Tiếp tục học</h2>
          <p className={`${SMALL} text-muted`}>
            Bài chưa xong được xếp lên trước, theo thứ tự trong khóa.
          </p>
        </div>
        <div className="-mr-2.5 flex">
          <button
            type="button"
            aria-label="Trang trước"
            disabled={current === 0}
            onClick={() => setPage(current - 1)}
            className={arrow}
          >
            <IconChevronLeft size={20} />
          </button>
          <button
            type="button"
            aria-label="Trang sau"
            disabled={current >= pageCount - 1}
            onClick={() => setPage(current + 1)}
            className={arrow}
          >
            <IconChevronRight size={20} />
          </button>
        </div>
      </div>
      <div className="mt-5 grid gap-x-8 gap-y-6 md:grid-cols-[1.1fr_1fr]">
        {isPending &&
          Array.from({ length: 3 }, (_, i) => (
            <div
              key={i}
              className={`animate-pulse rounded-[20px] bg-page ${i === 0 ? "h-[280px] md:row-span-2" : "h-[90px]"}`}
            />
          ))}
        {!isPending &&
          visible.map((l, i) => (
            <LessonItem
              key={l.lessonId}
              lesson={l}
              index={current * PAGE_SIZE + i}
              big={i === 0}
              progress={progress.get(l.lessonCode) ?? 0}
            />
          ))}
      </div>
      {!isPending && lessons.length === 0 && (
        <p className="text-muted">
          {failed ? "Không tải được danh sách bài học." : "Chưa có bài học nào."}
        </p>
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
function LearningPath({ courseId }: { courseId: number | undefined }) {
  const plan = usePlan(courseId);
  const day = plan.data?.state === "ready" ? plan.data.days[0] : undefined;
  const link = courseId !== undefined ? `/lo-trinh?khoa=${courseId}` : "/lo-trinh";
  return (
    <section>
      <div className="flex items-baseline justify-between gap-4">
        <h2 className={H2}>Lộ trình của bạn</h2>
        <Link to={link} className={LINK}>
          Xem toàn bộ<span className="hidden sm:inline"> lộ trình</span>
        </Link>
      </div>
      {day && day.items.length > 0 ? (
        <ul className="mt-4 space-y-1">
          {day.items.slice(0, 4).map((item) => (
            <li key={item.id}>
              <Link to={link} className="group flex items-center gap-4 py-2">
                <span
                  aria-hidden="true"
                  className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                    item.status === "done" ? "bg-ok text-white" : "border-2 border-brand-bar"
                  }`}
                >
                  {item.status === "done" && <IconCheck size={18} />}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block font-medium text-ink group-hover:text-brand-ink">
                    {item.kind === "practice"
                      ? (item.skill_name ?? "Kỹ năng")
                      : (item.lesson_title ?? "Bài học")}
                  </span>
                  <span className={`${SMALL} block text-muted`}>
                    {PLAN_KIND_LABEL[item.kind]} · {item.minutes} phút
                  </span>
                </span>
                <span
                  className={`${SMALL} shrink-0 ${item.status === "done" ? "font-medium text-ok" : "text-muted"}`}
                >
                  {item.status === "done"
                    ? "Xong"
                    : item.status === "skipped"
                      ? "Bỏ qua"
                      : "Chưa làm"}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      ) : (
        <div className="mt-3">
          <p className="text-[16px] font-medium leading-[26px] text-ink">
            {plan.data?.pending ? "AI đang lập lộ trình…" : "Chưa có lộ trình"}
          </p>
          <p className={`${SMALL} text-muted`}>
            {plan.data?.pending
              ? "Lộ trình sẽ hiện ở đây khi AI xếp xong."
              : "Mở trang Lộ trình học để đặt mục tiêu và để AI lập lộ trình cho bạn."}
          </p>
        </div>
      )}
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
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={H3}>Nhịp học</h3>
        <span className={`${SMALL} text-muted`}>{minutes7d} phút trong 7 ngày</span>
      </div>
      {max > 0 && (
        <div className="mt-3 grid grid-cols-4 items-end gap-3 text-center">
          {DAY_PARTS.map((d, i) => (
            <div key={d.key} className={SMALL}>
              <span className="block font-medium text-ink">{counts[i]}</span>
              <span
                className={`mx-auto mt-1 block w-9 rounded-full ${
                  counts[i] === max ? "bg-brand" : "bg-brand-bar"
                }`}
                style={{ height: `${Math.max(6, (counts[i] / max) * 84)}px` }}
              />
              <span className="mt-1 block text-muted">{d.label}</span>
            </div>
          ))}
        </div>
      )}
      <p className={`${SMALL} mt-3 text-muted`}>
        {top
          ? `Số câu đã làm theo buổi, 30 ngày qua. Bạn hay làm bài vào buổi ${top}.`
          : "Chưa có dữ liệu. Làm vài phiên luyện tập để thấy nhịp học."}
      </p>
    </section>
  );
}

function CompetencyPrediction({ items }: { items: CourseOverview[] }) {
  // Chỉ vẽ thang cho khóa đã có gì để xem; các khóa còn lại gộp một dòng
  const shown = items.filter((it) => it.score !== null || it.mastery?.pending);
  const rest = items.length - shown.length;
  return (
    <section>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={H3}>Dự đoán năng lực</h3>
        <Link to="/nang-luc" className={LINK}>
          Chi tiết
        </Link>
      </div>
      <ul className="mt-2 space-y-5">
        {shown.map((it) => {
          const p = it.mastery?.state === "ready" ? it.mastery.prediction : null;
          const open = p && p.actual_percent === null ? p : null;
          return (
            <li key={it.course.id}>
              <Link to={`/nang-luc?khoa=${it.course.id}`} className="group block">
                <span className={`${SMALL} block text-ink group-hover:text-brand-ink`}>
                  {it.course.title}
                </span>
                <span className="relative my-2.5 block h-2 rounded-full bg-brand-bar/60" aria-hidden="true">
                  {open && (
                    <span
                      className="absolute inset-y-0 rounded-full bg-brand"
                      style={{ left: `${open.low}%`, width: `${Math.max(2, open.high - open.low)}%` }}
                    />
                  )}
                  {it.score !== null && (
                    <span
                      className="absolute -top-1 h-4 w-1 rounded-full bg-ink"
                      style={{ left: `calc(${it.score}% - 2px)` }}
                    />
                  )}
                </span>
                {it.score !== null && (
                  <span className={`${SMALL} block font-medium text-ink`}>
                    Vạch đen: điểm hiện tại {it.score}/100
                  </span>
                )}
                {(open || it.mastery?.pending) && (
                  <span className={`${SMALL} block font-medium text-brand-ink`}>
                    {it.mastery?.pending
                      ? "AI đang cập nhật dự đoán…"
                      : `Vạch tím: AI đoán phiên tới ${open?.low}–${open?.high}%`}
                  </span>
                )}
              </Link>
            </li>
          );
        })}
      </ul>
      {rest > 0 && (
        <p className={`${SMALL} mt-3 text-muted`}>
          {shown.length > 0
            ? `${rest} khóa khác chưa có dự đoán.`
            : "Nộp một phiên luyện tập để AI dự đoán."}
        </p>
      )}
    </section>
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
    <section className="rounded-[18px] bg-white p-5">
      <h3 className={`${SMALL} flex items-center gap-1.5 font-semibold text-brand-ink`}>
        <Sparkle size={14} /> Gợi ý từ AI
      </h3>
      <p className="mt-2 text-ink">
        {skill
          ? `AI đánh giá "${skill.name}" đang ở mức ${LEVEL_LABEL[skill.level] ?? skill.level}. Luyện thêm kỹ năng này trước.`
          : "Học một bài rồi luyện tập để nhận gợi ý cho riêng bạn."}
      </p>
      {tip && <p className="mt-2 text-ink">{tip}</p>}
      <Link
        to={
          skill && focus
            ? `/luyen-tap?khoa=${focus.course.id}&ky-nang=${skill.skill_id}`
            : focus
              ? `/luyen-tap?khoa=${focus.course.id}`
              : "/luyen-tap"
        }
        className="mt-4 flex h-11 items-center justify-center rounded-full bg-brand-ink px-4 text-[14px] font-semibold text-white transition hover:bg-brand-deep"
      >
        {skill ? "Luyện kỹ năng này 10 phút" : "Bắt đầu luyện 10 phút"}
      </Link>
    </section>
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
  const scoreLabel = overview.aiPending
    ? "AI đang cập nhật…"
    : overallScore === null
      ? "Nộp một phiên để AI đánh giá"
      : `Trên thang 100, trung bình ${items.reduce((n, it) => n + it.assessedSkills, 0)} kỹ năng`;

  return (
    <div className="grid gap-x-10 gap-y-12 text-[15px] leading-[25px] text-ink-2 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-11">
        <Hero
          name={givenName(user?.full_name ?? "")}
          lesson={lessons[0]}
          started={started}
          isPending={isPending}
        />
        <Stats
          score={overallScore}
          scoreLabel={scoreLabel}
          done={completedLessons}
          total={lessons.length}
          days={activeDays7d}
          courseId={focus?.course.id}
        />
        <Orientation />
        <ContinueLearning
          lessons={lessons}
          progress={progress}
          isPending={isPending}
          failed={Boolean(error)}
        />
        <JourneyOverview focus={focus} />
        <LearningPath courseId={focus?.course.id} />
      </div>
      <aside className="min-w-0 self-start rounded-[24px] bg-page p-5 sm:p-7">
        <h2 className={`${H2} mb-5`}>Việc học của bạn</h2>
        <LearningRhythm focus={focus} minutes7d={overview.studyMinutes7d} />
        <div className="mt-9">
          <CompetencyPrediction items={items} />
        </div>
        <div className="mt-8">
          <SmallStep focus={focus} />
        </div>
      </aside>
    </div>
  );
}
