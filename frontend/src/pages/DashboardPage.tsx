import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { flattenLessons, useCourseDetails, type LessonEntry } from "../api/content";
import { usePlan } from "../api/plan";
import { useTrackMatrix } from "../api/track";
import type { DayPart, PlanItemKind } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { IconChevronLeft, IconChevronRight, Sparkle } from "../components/Icons";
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

function NextLesson({ lesson, started }: { lesson: LessonEntry; started: boolean }) {
  return (
    <section className="flex flex-col gap-5 rounded-[8px] bg-brand-ink p-5 text-white sm:flex-row sm:items-center sm:justify-between sm:p-6">
      <div className="min-w-0">
        <p className={`${SMALL} text-white/85`}>{started ? "Bài tiếp theo" : "Bài đầu tiên"}</p>
        <p className="mt-1 text-pretty text-[20px] font-semibold leading-[29px]">{lesson.title}</p>
        <p className={`${SMALL} mt-1 text-white/85`}>
          {lesson.courseTitle} · {lesson.estMinutes} phút
        </p>
      </div>
      <Link
        to={`/bai-hoc/${lesson.lessonId}`}
        className="inline-flex h-11 shrink-0 items-center justify-center rounded-[6px] bg-white px-5 text-[15px] font-semibold text-brand-ink transition hover:bg-brand-soft focus-visible:outline-white"
      >
        {started ? "Học tiếp" : "Bắt đầu học"}
      </Link>
    </section>
  );
}

function Stat({ value, label, to }: { value: string; label: string; to: string }) {
  return (
    <Link
      to={to}
      className="group flex items-baseline justify-between gap-4 py-3 sm:block sm:px-6 sm:py-0 sm:first:pl-0 sm:last:pr-0"
    >
      <span className="block whitespace-nowrap text-[22px] font-semibold leading-[32px] text-ink transition group-hover:text-brand-ink sm:text-[26px] sm:leading-[36px]">
        {value}
      </span>
      <span className={`${SMALL} block text-right text-muted sm:text-left`}>{label}</span>
    </Link>
  );
}

/** Định hướng (Tầng 1) */
function Orientation() {
  const { data, isPending, error } = useTrackMatrix();
  if (error) return null;
  if (isPending || !data) return <div className="h-[82px] animate-pulse rounded-[6px] bg-page" />;
  const near = data.nodes.filter((n) => n.ring === "near").slice(0, 2);
  return (
    <section className="border-y border-line py-4">
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2">
        <div className="min-w-0">
          <h2 className={`${SMALL} text-muted`}>Định hướng học tập</h2>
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
    </section>
  );
}

function LessonItem({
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
      className="group grid grid-cols-[112px_minmax(0,1fr)] gap-4 md:block"
    >
      {/* Phóng ảnh từ mép trái để cắt nút trái tim vẽ sẵn ở góc phải ảnh mẫu */}
      <div className="aspect-[214/128] self-start overflow-hidden rounded-[6px] bg-brand-soft">
        <img
          src={CARD_IMAGES[index % CARD_IMAGES.length]}
          alt=""
          loading="lazy"
          className="h-full w-full origin-left scale-[1.34] object-fill"
        />
      </div>
      <div className="min-w-0 md:mt-3">
        <p className="line-clamp-3 text-[16px] font-semibold leading-[25px] text-ink group-hover:text-brand-ink">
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
          <span className="mt-2 block h-[4px] bg-line" aria-hidden="true">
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
    "flex h-10 w-10 items-center justify-center rounded-[6px] text-brand-ink transition hover:bg-brand-soft disabled:text-faint/60 disabled:hover:bg-transparent";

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
      <div className="mt-5 grid gap-6 md:grid-cols-3">
        {isPending &&
          Array.from({ length: 3 }, (_, i) => (
            <div key={i} className="h-[240px] animate-pulse rounded-[6px] bg-page" />
          ))}
        {!isPending &&
          visible.map((l, i) => (
            <LessonItem
              key={l.lessonId}
              lesson={l}
              index={current * PAGE_SIZE + i}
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
        <ul className="mt-3 border-t border-line">
          {day.items.slice(0, 4).map((item) => (
            <li key={item.id} className="border-b border-line">
              <Link to={link} className="group flex items-baseline justify-between gap-4 py-3">
                <span className="min-w-0">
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
        <div className="mt-3 border-t border-line pt-4">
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
                className={`mx-auto mt-1 block w-10 rounded-t-[3px] ${
                  counts[i] === max ? "bg-brand" : "bg-brand-bar"
                }`}
                style={{ height: `${Math.max(3, (counts[i] / max) * 80)}px` }}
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
                <span className="relative my-2.5 block h-[6px] rounded-[3px] bg-line" aria-hidden="true">
                  {open && (
                    <span
                      className="absolute inset-y-0 rounded-[3px] bg-brand"
                      style={{ left: `${open.low}%`, width: `${Math.max(2, open.high - open.low)}%` }}
                    />
                  )}
                  {it.score !== null && (
                    <span
                      className="absolute -top-[4px] h-[14px] w-[3px] bg-ink"
                      style={{ left: `calc(${it.score}% - 1px)` }}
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
                      : `Vạch tím: AI đoán phiên tới đúng ${open?.low}–${open?.high}%`}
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
    <section className="rounded-[6px] bg-white p-4">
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
        className="mt-4 flex h-11 items-center justify-center rounded-[6px] bg-brand-ink px-4 text-[14px] font-semibold text-white transition hover:bg-brand-deep"
      >
        {skill ? "Luyện kỹ năng này 10 phút" : "Bắt đầu luyện 10 phút"}
      </Link>
    </section>
  );
}

function SideDivider({ children }: { children: ReactNode }) {
  return <div className="mt-6 border-t border-line pt-6">{children}</div>;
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
    ? "Điểm năng lực, AI đang cập nhật…"
    : overallScore === null
      ? "Điểm năng lực, nộp một phiên để AI đánh giá"
      : `Điểm năng lực, trung bình ${items.reduce((n, it) => n + it.assessedSkills, 0)} kỹ năng`;

  return (
    <div className="grid gap-x-12 gap-y-12 text-[15px] leading-[25px] text-ink-2 xl:grid-cols-[minmax(0,1fr)_340px]">
      <div className="min-w-0 space-y-12">
        <div>
          <h1 className="text-balance text-[28px] font-semibold leading-[38px] tracking-[-0.01em] text-ink sm:text-[32px] sm:leading-[42px]">
            Chào mừng trở lại, {givenName(user?.full_name ?? "")}
          </h1>
          <p className="mt-1 text-[16px] leading-[26px] text-muted">
            Biến kiến thức của bạn thành sự tự tin.
          </p>
          <div className="mt-6">
            {isPending ? (
              <div className="h-[132px] animate-pulse rounded-[8px] bg-page" />
            ) : (
              lessons[0] && <NextLesson lesson={lessons[0]} started={started} />
            )}
          </div>
          <div className="mt-4 grid divide-y divide-line sm:mt-6 sm:grid-cols-3 sm:divide-x sm:divide-y-0">
            <Stat
              to={focus ? `/nang-luc?khoa=${focus.course.id}` : "/nang-luc"}
              value={`${overallScore ?? "—"}/100`}
              label={scoreLabel}
            />
            <Stat
              to="/thu-vien"
              value={`${completedLessons}/${lessons.length || "—"} bài`}
              label="Đã hoàn thành"
            />
            <Stat
              to={focus ? `/hanh-vi?khoa=${focus.course.id}` : "/hanh-vi"}
              value={`${activeDays7d}/7 ngày`}
              label="Có học trong tuần qua"
            />
          </div>
        </div>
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
      <aside className="min-w-0 self-start rounded-[8px] bg-page p-5 sm:p-6">
        <h2 className={`${H2} mb-5`}>Việc học của bạn</h2>
        <LearningRhythm focus={focus} minutes7d={overview.studyMinutes7d} />
        <SideDivider>
          <CompetencyPrediction items={items} />
        </SideDivider>
        <div className="mt-6">
          <SmallStep focus={focus} />
        </div>
      </aside>
    </div>
  );
}
