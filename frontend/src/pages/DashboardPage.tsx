import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { flattenLessons, useCourseDetails, type LessonEntry } from "../api/content";
import { useAuth } from "../auth/useAuth";
import { Avatar } from "../components/Avatar";
import { givenName } from "../components/names";
import {
  IconArrowRight,
  IconBook,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconPlay,
  IconRoute,
  IconTrend,
} from "../components/Icons";
import { BannerSparkles } from "../components/Sparkles";

const CARD_IMAGES = ["/images/lesson-1.jpg", "/images/lesson-2.jpg", "/images/lesson-3.jpg"];
const TAG_STYLES = [
  "bg-sky-soft text-sky",
  "bg-brand-soft text-brand-ink",
  "bg-pink-soft text-pink",
];
const PAGE_SIZE = 3;

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-[22px] bg-white ${className}`}>{children}</section>;
}

/* ---------------- Cột chính ---------------- */

function Banner({ firstLesson }: { firstLesson?: LessonEntry }) {
  return (
    <section className="relative overflow-hidden rounded-[24px] bg-brand px-6 py-7 text-white sm:px-[26px] sm:py-[26px]">
      <BannerSparkles />
      <div className="relative">
        <p className="eyebrow text-[11px] text-white/90">Lộ trình học cá nhân hóa của bạn</p>
        <h1 className="mt-3 max-w-[440px] text-[28px] font-semibold leading-[1.18] tracking-[-0.02em] sm:text-[34px]">
          Biến kiến thức của bạn thành sự tự tin.
        </h1>
        <p className="mt-4 text-[14px] text-[#E7E1FF]">
          Bước nhỏ hôm nay. Kỹ năng vững ngày mai.
        </p>
        {firstLesson ? (
          <Link
            to={`/bai-hoc/${firstLesson.lessonId}`}
            className="mt-6 inline-flex h-[42px] items-center gap-6 rounded-full bg-ink pl-[18px] pr-[6px] text-[13px] font-medium text-white transition hover:bg-black"
          >
            Bắt đầu học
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
}: {
  icon: ReactNode;
  tone: string;
  title: string;
  sub: string;
}) {
  return (
    <Panel className="flex items-center gap-4 px-3.5 py-4">
      <span className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-[14px] ${tone}`}>
        {icon}
      </span>
      <div className="min-w-0">
        <p className="text-[16px] font-medium text-ink">{title}</p>
        <p className="mt-1.5 text-[12px] text-muted">{sub}</p>
      </div>
    </Panel>
  );
}

function LessonCard({ lesson, index }: { lesson: LessonEntry; index: number }) {
  return (
    <Link
      to={`/bai-hoc/${lesson.lessonId}`}
      className="group flex flex-col rounded-[20px] bg-white p-3.5 transition hover:shadow-[0_10px_28px_rgb(24_23_31/0.07)]"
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
      <span className="mt-3 h-[3px] rounded-full bg-track" aria-hidden="true" />
      <div className="mt-3 flex items-center gap-2.5">
        <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-soft text-[10px] font-semibold text-brand-ink">
          {lesson.courseTitle.slice(0, 2).toUpperCase()}
        </span>
        <div className="min-w-0">
          <p className="truncate text-[11px] text-ink">{lesson.courseTitle}</p>
          <p className="text-[10px] text-muted">
            {lesson.estMinutes} phút{lesson.hasVideo ? " · Video" : ""}
          </p>
        </div>
      </div>
    </Link>
  );
}

function ContinueLearning({
  lessons,
  isPending,
  failed,
}: {
  lessons: LessonEntry[];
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
          <p className="mt-1 text-[12px] text-muted">Các bài trong khóa đang mở, theo thứ tự.</p>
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
            <LessonCard key={l.lessonId} lesson={l} index={current * PAGE_SIZE + i} />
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

function LearningPathTable() {
  return (
    <section>
      <div className="flex items-end justify-between gap-4">
        <h2 className="text-[22px] font-medium text-ink">Lộ trình của bạn</h2>
        <Link to="/lo-trinh" className="text-[14px] text-brand-ink hover:text-brand-deep">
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
        <div className="flex items-center gap-4 py-6">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
            <IconRoute size={18} />
          </span>
          <div>
            <p className="text-[14px] font-medium text-ink">Chưa có lộ trình</p>
            <p className="mt-0.5 text-[12px] text-muted">
              Lộ trình sẽ được đề xuất sau khi bạn học và luyện tập.
            </p>
          </div>
        </div>
      </Panel>
    </section>
  );
}

/* ---------------- Cột phải ---------------- */

const WEEKDAYS = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

function currentWeekLabel(): string {
  const now = new Date();
  const monday = new Date(now);
  monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
  const sunday = new Date(monday);
  sunday.setDate(monday.getDate() + 6);
  const fmt = (d: Date) =>
    `${String(d.getDate()).padStart(2, "0")}/${String(d.getMonth() + 1).padStart(2, "0")}`;
  return `${fmt(monday)}–${fmt(sunday)}`;
}

function LearningRhythm() {
  return (
    <div className="rounded-[18px] bg-page px-4 pb-3.5 pt-4">
      <div className="flex items-baseline justify-between">
        <h3 className="text-[15px] font-medium text-ink">Nhịp học</h3>
        <span className="text-[12px] text-brand-ink">— giờ</span>
      </div>
      <div className="relative mt-4 grid grid-cols-[22px_1fr] gap-2">
        <div className="flex h-[88px] flex-col justify-between text-[9px] text-muted">
          <span>80</span>
          <span>40</span>
          <span>0</span>
        </div>
        <div className="relative h-[88px]">
          {[0, 50, 100].map((top) => (
            <span
              key={top}
              className="absolute inset-x-0 h-px bg-[#E4E1EC]"
              style={{ top: `${top}%` }}
            />
          ))}
          <span className="absolute inset-0 flex items-center justify-center">
            <span className="bg-page px-2 text-[12px] text-muted">Chưa có dữ liệu</span>
          </span>
        </div>
        <span />
        <div className="grid grid-cols-7 text-center text-[9px] text-muted">
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
      </div>
      <p className="mt-3 text-[10px] text-muted">Số phút tập trung · {currentWeekLabel()}</p>
      <p className="mt-0.5 text-[10px] text-brand-ink">Học vài bài để thấy nhịp học của bạn.</p>
    </div>
  );
}

function CompetencyPrediction({ subjects }: { subjects: string[] }) {
  return (
    <div>
      <h3 className="text-[20px] font-medium text-ink">Dự đoán năng lực</h3>
      <p className="mt-1 text-[13px] text-muted">4 tuần tới, nhìn nhanh.</p>
      <div className="mt-4 space-y-4">
        {subjects.map((s) => (
          <div key={s}>
            <div className="flex justify-between text-[12px]">
              <span className="truncate pr-3 text-ink">{s}</span>
              <span className="text-faint">— → —</span>
            </div>
            <span className="mt-2 block h-[3px] rounded-full bg-track" />
          </div>
        ))}
      </div>
      <p className="mt-6 text-[10px] text-muted">Chưa có dữ liệu luyện tập để dự đoán.</p>
    </div>
  );
}

function SmallStep() {
  return (
    <div className="rounded-[18px] bg-brand-tint px-4 pb-3.5 pt-5">
      <p className="text-[14px] font-medium text-ink">Một bước nhỏ. Một kỹ năng vững hơn.</p>
      <p className="mt-2 text-[11px] text-muted">Chưa có gợi ý cho bạn.</p>
      <button
        type="button"
        disabled
        title="Chưa có"
        className="mt-3 flex h-[30px] w-full cursor-not-allowed items-center justify-between rounded-full bg-white px-4 text-[11px] text-brand-ink/70"
      >
        <span className="flex-1 text-center">Bắt đầu luyện 10 phút</span>
        <IconArrowRight size={14} />
      </button>
    </div>
  );
}

function YourLearning({ name, subjects }: { name: string; subjects: string[] }) {
  return (
    <Panel className="px-[22px] pb-5 pt-6">
      <h2 className="text-[20px] font-medium text-ink">Việc học của bạn</h2>

      <div className="relative mx-auto mt-5 h-[150px] w-[150px]">
        <svg viewBox="0 0 150 150" className="absolute inset-0" aria-hidden="true">
          <circle cx="75" cy="75" r="72" fill="none" stroke="#E9E5F7" strokeWidth="2" />
        </svg>
        <Avatar name={name} size={118} className="absolute left-4 top-4" />
        <span className="absolute -right-6 top-3 rounded-full bg-brand px-2 py-1 text-[10px] font-medium text-white">
          —%
        </span>
      </div>

      <p className="mt-6 text-center text-[20px] font-medium text-ink">
        Chào mừng trở lại, {givenName(name)}
      </p>
      <p className="mt-2 text-center text-[12px] text-muted">Chưa đặt mục tiêu tuần.</p>

      <div className="mt-7 flex items-center justify-between">
        <span className="text-[11px] text-muted">— / — ngày học</span>
        <span className="flex gap-1.5" aria-hidden="true">
          {Array.from({ length: 6 }, (_, i) => (
            <span key={i} className="h-[3px] w-3.5 rounded-full bg-[#E4E1EC]" />
          ))}
        </span>
      </div>

      <div className="mt-5">
        <LearningRhythm />
      </div>
      <div className="mt-9">
        <CompetencyPrediction subjects={subjects} />
      </div>
      <div className="mt-5">
        <SmallStep />
      </div>
    </Panel>
  );
}

/* ---------------- Trang ---------------- */

export function DashboardPage() {
  const { user } = useAuth();
  const { data: courses, isPending, error } = useCourseDetails();
  const lessons = useMemo(() => flattenLessons(courses), [courses]);
  const subjects = courses.map((c) => c.title);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_362px]">
      <div className="min-w-0 space-y-6">
        <Banner firstLesson={lessons[0]} />
        <div className="grid gap-6 md:grid-cols-3">
          <StatCard
            tone="bg-brand-soft text-brand"
            icon={<IconTrend size={22} />}
            title="— / 100"
            sub="Điểm năng lực · chưa có"
          />
          <StatCard
            tone="bg-pink-soft text-pink"
            icon={<IconRoute size={22} />}
            title={`— / ${lessons.length || "—"} bài học`}
            sub="Đã hoàn thành · chưa có"
          />
          <StatCard
            tone="bg-sky-soft text-sky"
            icon={<IconClock size={22} />}
            title="— ngày liên tiếp"
            sub="Chuỗi ngày học · chưa có"
          />
        </div>
        <ContinueLearning lessons={lessons} isPending={isPending} failed={Boolean(error)} />
        <LearningPathTable />
      </div>
      <div className="min-w-0">
        <YourLearning name={user?.full_name ?? ""} subjects={subjects.length ? subjects : ["—"]} />
      </div>
    </div>
  );
}
