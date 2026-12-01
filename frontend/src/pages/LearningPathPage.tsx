import { useMemo, useState, type FormEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import {
  getPlan,
  useGoal,
  usePlan,
  usePlanItemFeedback,
  useRefreshPlan,
  useSaveGoal,
} from "../api/plan";
import { useStartSession } from "../api/practice";
import type {
  GoalOut,
  LessonPlanStatus,
  LessonStateOut,
  PlanDayOut,
  PlanItemKind,
  PlanItemOut,
  PlanOut,
} from "../api/types";
import { formatTime } from "../components/format";
import {
  IconArrowRight,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconClock,
  IconLock,
  IconPlay,
  IconPractice,
  IconRefresh,
  IconTrend,
  Sparkle,
} from "../components/Icons";
import { InsightPageShell, RerunButton } from "../components/InsightPage";
import { useInsightCourse } from "../hooks/useInsightCourse";

// Khớp backend app/modules/ai/plan.py
const STATUS: Record<
  LessonPlanStatus,
  { label: string; chip: string; orb: string; line: string }
> = {
  review_urgent: {
    label: "Ôn gấp",
    chip: "bg-[#FCF1EB] text-warn border-[#f3d1bd]",
    orb: "bg-[#FCF1EB] text-warn border-warn/50",
    line: "bg-[#f0c7ae]",
  },
  continue: {
    label: "Học tiếp",
    chip: "bg-brand-soft text-brand-ink border-brand/35",
    orb: "bg-brand text-white border-brand shadow-[0_4px_12px_rgb(117_97_231/0.35)]",
    line: "bg-brand/40",
  },
  extra_practice: {
    label: "Luyện thêm",
    chip: "bg-sky-soft text-sky border-sky/35",
    orb: "bg-sky-soft text-sky border-sky/50",
    line: "bg-sky/35",
  },
  skip_mastered: {
    label: "Đã vững",
    chip: "bg-[#E8F4EF] text-ok border-ok/35",
    orb: "bg-[#E8F4EF] text-ok border-ok/50",
    line: "bg-ok/40",
  },
  locked: {
    label: "Chưa mở",
    chip: "bg-page text-muted border-line",
    orb: "bg-page text-faint border-line",
    line: "bg-line",
  },
};

const KIND_META: Record<
  PlanItemKind,
  { label: string; tone: string; pill: string; icon: typeof IconBook }
> = {
  new_lesson: {
    label: "Học bài mới",
    tone: "bg-brand-soft text-brand-ink",
    pill: "bg-brand-soft/80 text-brand-ink",
    icon: IconBook,
  },
  review: {
    label: "Ôn lại bài",
    tone: "bg-[#FCF1EB] text-warn",
    pill: "bg-[#FCF1EB] text-warn",
    icon: IconRefresh,
  },
  practice: {
    label: "Luyện tập",
    tone: "bg-sky-soft text-sky",
    pill: "bg-sky-soft text-sky",
    icon: IconPractice,
  },
  unit_test: {
    label: "Kiểm tra chương",
    tone: "bg-pink-soft text-pink",
    pill: "bg-pink-soft text-pink",
    icon: IconTrend,
  },
  mock: {
    label: "Thi thử",
    tone: "bg-pink-soft text-pink",
    pill: "bg-pink-soft text-pink",
    icon: IconTrend,
  },
};

const DIFFICULTY_META: Record<1 | 2 | 3, { label: string; className: string }> = {
  1: { label: "Cơ bản", className: "bg-[#E8F4EF] text-ok" },
  2: { label: "Trung bình", className: "bg-sky-soft text-sky" },
  3: { label: "Nâng cao", className: "bg-[#FCF1EB] text-warn" },
};

const REFRESH_NOTE: Record<string, string> = {
  up_to_date: "Chưa có dữ liệu mới kể từ lần lập trước, lộ trình vẫn như cũ.",
  already_pending: "Đang có một lần lập lộ trình chờ chạy.",
  insufficient_data: "Khóa học chưa có bài nào để lập lộ trình.",
};

function GlassCard({ className = "", children }: { className?: string; children: ReactNode }) {
  return (
    <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>
  );
}

function localISO(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function shortDayParts(day: string): { top: string; sub: string; isToday: boolean } {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  const [y, m, d] = day.split("-").map(Number);
  const ddmm = `${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
  if (day <= localISO(today)) return { top: "Hôm nay", sub: ddmm, isToday: true };
  if (day === localISO(tomorrow)) return { top: "Ngày mai", sub: ddmm, isToday: false };
  const date = new Date(y, m - 1, d);
  const weekday = date.getDay() === 0 ? "CN" : `Thứ ${date.getDay() + 1}`;
  return { top: weekday, sub: ddmm, isToday: false };
}

function itemTitle(item: PlanItemOut): string {
  if (item.kind === "practice") return item.skill_name ?? "Luyện tập kỹ năng";
  return item.lesson_title ?? "Bài học";
}

/** Ẩn các câu lý do lặp nguyên văn tiêu đề bài để giảm chữ thừa trên thẻ việc. */
function conciseItemReason(item: PlanItemOut): string | null {
  const reason = item.reason.trim();
  if (!reason) return null;
  const title = itemTitle(item).toLocaleLowerCase("vi");
  const norm = reason.toLocaleLowerCase("vi").replace(/\.$/, "");
  if (
    norm === title ||
    norm === `học bài mới: ${title}` ||
    norm === `học bài mới: ${title}, sau khi xong bài nền`
  ) {
    return item.reason.includes("sau khi xong bài nền")
      ? "Mở tiếp sau khi hoàn thành bài nền trước đó."
      : null;
  }
  return reason;
}

/** Rút gọn câu lý do dài của bài chưa mở thành nhãn điều kiện ngắn gọn. */
function shortLessonReason(lesson: LessonStateOut): { prereq?: string; text?: string } {
  const raw = lesson.reason.trim();
  if (!raw) return {};
  if (lesson.status === "locked") {
    const match = raw.match(/Cần vững\s+(.+?)\s+trước/i);
    if (match) {
      const clean = match[1].split(":")[0].trim();
      return { prereq: clean };
    }
  }
  return { text: raw };
}

/* ---------------- Hàng 1: Tổng quan & Mục tiêu (Liquid Glass) ---------------- */

function OnTrackBadge({ plan }: { plan: PlanOut }) {
  if (plan.goal && plan.goal.days_left === null) {
    return (
      <span className="rounded-full bg-page px-3 py-1 text-[11.5px] font-medium text-muted">
        Chưa đặt ngày thi
      </span>
    );
  }
  if (plan.on_track === null) return null;
  return plan.on_track ? (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#E8F4EF] px-3 py-1 text-[11.5px] font-semibold text-ok">
      <span className="h-1.5 w-1.5 rounded-full bg-ok" /> Kịp mục tiêu
    </span>
  ) : (
    <span className="inline-flex items-center gap-1.5 rounded-full bg-[#FCF1EB] px-3 py-1 text-[11.5px] font-semibold text-warn">
      <span className="h-1.5 w-1.5 rounded-full bg-warn" /> Chưa kịp mục tiêu
    </span>
  );
}

function OverviewPanel({ courseId, plan }: { courseId: number; plan: PlanOut | undefined }) {
  const refresh = useRefreshPlan(courseId);
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(plan?.pending) || refresh.isPending;

  const totalLessons = plan?.lessons.length ?? 0;
  const doneLessons =
    plan?.lessons.filter((l) => l.done || l.status === "skip_mastered").length ?? 0;
  const lessonPct = totalLessons ? Math.round((doneLessons / totalLessons) * 100) : 0;

  const allItems = plan?.days.flatMap((d) => d.items) ?? [];
  const doneItems = allItems.filter((i) => i.status === "done").length;
  const weekPct = allItems.length ? Math.round((doneItems / allItems.length) * 100) : 0;

  return (
    <GlassCard className="flex h-full flex-col px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[19px] font-semibold text-ink">Lộ trình tuần này</h2>
            {plan?.state === "ready" && <OnTrackBadge plan={plan} />}
          </div>
          <p className="mt-1 text-[12px] text-muted">
            {plan?.generated_at
              ? `Phiên bản ${plan.version} · cập nhật ${formatTime(plan.generated_at)}${
                  plan.source === "fallback"
                    ? " · hệ thống tự lập"
                    : plan.model
                      ? ` · AI ${plan.model}`
                      : ""
                }`
              : "AI đọc mục tiêu, năng lực và cách học của bạn để xếp lịch 7 ngày."}
          </p>
        </div>
        <RerunButton
          busy={busy}
          idleLabel={plan?.state === "ready" ? "Lập lại" : "Lập lộ trình"}
          busyLabel="Đang lập…"
          onClick={() => refresh.mutate()}
        />
      </div>

      {note && <p className="mt-3 text-[12.5px] text-muted">{note}</p>}
      {refresh.error && (
        <p className="mt-3 text-[12.5px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu lập lộ trình.")}
        </p>
      )}
      {plan?.last_failed && !plan.pending && (
        <p className="mt-3 text-[12.5px] text-warn">
          Lần lập gần nhất không thành công, đang hiện lộ trình trước đó.
        </p>
      )}

      {plan?.state === "ready" && (
        <>
          {/* 3 chỉ số trực quan thay cho tường văn bản */}
          <div className="mt-4 grid gap-2.5 sm:grid-cols-3">
            <div className="liquid-glass-surface rounded-[16px] px-3.5 py-3">
              <p className="text-[11px] font-medium text-muted">Tiến độ khóa</p>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-[17px] font-semibold text-ink">
                  {doneLessons}/{totalLessons}
                </span>
                <span className="text-[11.5px] font-medium text-ok">{lessonPct}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/90">
                <div
                  className="h-full rounded-full bg-ok transition-all duration-300"
                  style={{ width: `${lessonPct}%` }}
                />
              </div>
            </div>

            <div className="liquid-glass-surface rounded-[16px] px-3.5 py-3">
              <p className="text-[11px] font-medium text-muted">Việc tuần này</p>
              <div className="mt-1 flex items-baseline justify-between gap-2">
                <span className="text-[17px] font-semibold text-ink">
                  {doneItems}/{allItems.length}
                </span>
                <span className="text-[11.5px] font-medium text-brand-ink">{weekPct}%</span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-white/90">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-300"
                  style={{ width: `${weekPct}%` }}
                />
              </div>
            </div>

            <div className="liquid-glass-surface rounded-[16px] px-3.5 py-3">
              <p className="text-[11px] font-medium text-muted">Quỹ thời gian</p>
              <p className="mt-1 text-[17px] font-semibold text-ink">
                {plan.goal?.daily_minutes ?? 30} phút/ngày
              </p>
              <p className="mt-1 text-[11.5px] text-muted">
                {plan.goal?.days_left !== null && plan.goal?.days_left !== undefined
                  ? `Còn ${plan.goal.days_left} ngày tới kỳ thi`
                  : "Chưa đặt mốc ngày thi"}
              </p>
            </div>
          </div>

          {plan.summary && (
            <div className="liquid-glass-banner mt-4 flex items-start gap-2.5 rounded-[16px] px-4 py-3 text-[13px] leading-relaxed text-ink-2">
              <Sparkle size={16} className="mt-0.5 shrink-0 text-brand" />
              <p>{plan.summary}</p>
            </div>
          )}
        </>
      )}

      {plan?.state === "none" && (
        <p className="mt-4 text-[13.5px] text-muted">
          {plan.pending
            ? "AI đang lập lộ trình đầu tiên, trên máy chỉ có CPU có thể mất vài phút."
            : "Chưa có lộ trình. Đặt mục tiêu ở ô bên phải rồi bấm Lưu & lập lộ trình."}
        </p>
      )}
    </GlassCard>
  );
}

function GoalForm({ courseId, goal }: { courseId: number; goal: GoalOut | null }) {
  const save = useSaveGoal(courseId);
  const [target, setTarget] = useState(String(goal?.target_percent ?? 70));
  const [minutes, setMinutes] = useState(String(goal?.daily_minutes ?? 30));
  const [examDate, setExamDate] = useState(goal?.exam_date ?? "");

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      target_percent: Number(target),
      daily_minutes: Number(minutes),
      exam_date: examDate || null,
    });
  };

  const field = "liquid-glass-input mt-1 h-[38px] w-full rounded-[12px] px-3 text-[13px] text-ink";

  return (
    <GlassCard className="flex h-full flex-col px-5 py-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-[16px] font-semibold text-ink">Mục tiêu khóa học</h2>
        <span className="text-[11px] text-muted">Lưu để lập lại</span>
      </div>
      <form onSubmit={submit} className="mt-3.5 flex flex-1 flex-col gap-3">
        <label className="block text-[11.5px] font-medium text-muted">
          Ngày thi (tùy chọn)
          <input
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
            className={field}
          />
        </label>
        <div className="grid grid-cols-2 gap-2.5">
          <label className="block text-[11.5px] font-medium text-muted">
            Phút / ngày
            <input
              type="number"
              min={5}
              max={240}
              step={5}
              required
              value={minutes}
              onChange={(e) => setMinutes(e.target.value)}
              className={field}
            />
          </label>
          <label className="block text-[11.5px] font-medium text-muted">
            Mục tiêu % đúng
            <input
              type="number"
              min={1}
              max={100}
              required
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className={field}
            />
          </label>
        </div>
        <div className="mt-auto pt-1">
          <button
            type="submit"
            disabled={save.isPending}
            className="liquid-glass-thumb h-[40px] w-full rounded-full text-[13px] font-semibold text-white transition hover:brightness-105 disabled:opacity-60"
          >
            {save.isPending ? "Đang lưu…" : "Lưu & lập lại lộ trình"}
          </button>
          {save.isSuccess && <p className="mt-1.5 text-center text-[11.5px] text-ok">Đã lưu mục tiêu.</p>}
          {save.error && (
            <p className="mt-1.5 text-[11.5px] text-warn">
              {extractApiErrorMessage(save.error, "Không lưu được mục tiêu.")}
            </p>
          )}
        </div>
      </form>
    </GlassCard>
  );
}

/* ---------------- Hàng 2: Kế hoạch 7 ngày dạng Thanh chọn ngày Liquid Glass ---------------- */

function TaskTimelineRow({
  courseId,
  item,
  index,
  isLast,
  canAct,
}: {
  courseId: number;
  item: PlanItemOut;
  index: number;
  isLast: boolean;
  canAct: boolean;
}) {
  const navigate = useNavigate();
  const feedback = usePlanItemFeedback(courseId);
  const start = useStartSession();
  const [error, setError] = useState<string | null>(null);
  const done = item.status === "done";
  const skipped = item.status === "skipped";
  const meta = KIND_META[item.kind];
  const Icon = meta.icon;
  const diff = item.difficulty ? DIFFICULTY_META[item.difficulty] : null;
  const note = conciseItemReason(item);

  const startPractice = async () => {
    setError(null);
    try {
      const session = await start.mutateAsync({
        course_id: courseId,
        mode: "practice",
        skill_id: item.skill_id,
        difficulty: item.difficulty,
        size: Math.max(5, Math.min(20, Math.round(item.minutes / 2))),
        plan_item_id: item.id,
      });
      navigate(`/luyen-tap/${session.id}`);
    } catch (err) {
      setError(extractApiErrorMessage(err, "Không mở được phiên luyện tập."));
    }
  };

  return (
    <li className="relative flex gap-3.5">
      {/* Trục nối bước 1 → 2 → 3 */}
      <div className="flex flex-col items-center pt-1">
        <span
          className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full border text-[13px] font-semibold transition ${
            done
              ? "border-ok/40 bg-[#E8F4EF] text-ok"
              : skipped
                ? "border-warn/40 bg-[#FCF1EB] text-warn"
                : `border-white/90 ${meta.tone} shadow-sm`
          }`}
        >
          {done ? <IconCheck size={16} /> : <Icon size={16} />}
        </span>
        {!isLast && (
          <span
            aria-hidden="true"
            className={`my-1 w-[2px] flex-1 rounded-full ${done ? "bg-ok/35" : "bg-brand/20"}`}
          />
        )}
      </div>

      {/* Thẻ việc kính lỏng gọn gàng */}
      <div
        className={`liquid-glass-surface mb-3 flex-1 rounded-[18px] px-4 py-3.5 transition ${
          done ? "opacity-75" : skipped ? "border-[#f3d1bd]" : "hover:border-brand/30"
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className="text-[11px] font-semibold text-faint">Bước {index + 1}</span>
              <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${meta.pill}`}>
                {meta.label}
              </span>
              <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] text-muted">
                <IconClock size={11} />
                {item.minutes} phút
              </span>
              {diff && (
                <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${diff.className}`}>
                  {diff.label}
                </span>
              )}
              {done && (
                <span className="rounded-full bg-[#E8F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-ok">
                  Đã xong
                </span>
              )}
            </div>

            <p
              className={`mt-1.5 text-[15px] font-semibold leading-snug ${
                done ? "text-muted line-through" : "text-ink"
              }`}
            >
              {itemTitle(item)}
            </p>

            {note && <p className="mt-1 text-[12.5px] leading-relaxed text-muted">{note}</p>}
            {skipped && (
              <p className="mt-1 text-[12px] font-medium text-warn">
                Đã báo quá khó — AI đang xếp lại lộ trình phù hợp hơn.
              </p>
            )}
            {error && <p className="mt-1 text-[12px] text-warn">{error}</p>}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {canAct ? (
              <>
                {!done && !skipped && item.kind === "practice" && item.skill_id && (
                  <button
                    type="button"
                    onClick={startPractice}
                    disabled={start.isPending}
                    className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white transition hover:bg-black disabled:bg-ink/50"
                  >
                    <IconPlay size={12} />
                    {start.isPending ? "Đang mở…" : "Bắt đầu"}
                  </button>
                )}
                {!done && !skipped && item.kind !== "practice" && item.lesson_id && (
                  <Link
                    to={`/bai-hoc/${item.lesson_id}`}
                    className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white transition hover:bg-black"
                  >
                    Mở bài <IconArrowRight size={14} />
                  </Link>
                )}
                {done || skipped ? (
                  <button
                    type="button"
                    onClick={() => feedback.mutate({ id: item.id, status: "todo" })}
                    disabled={feedback.isPending}
                    className="h-[34px] rounded-full bg-white/80 px-3 text-[12px] text-muted transition hover:bg-white hover:text-ink"
                  >
                    Hoàn tác
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={() => feedback.mutate({ id: item.id, status: "done" })}
                      disabled={feedback.isPending}
                      className="inline-flex h-[36px] items-center gap-1 rounded-full border border-line bg-white/90 px-3 text-[12px] font-medium text-ink transition hover:border-ok/40 hover:bg-[#E8F4EF] hover:text-ok"
                    >
                      <IconCheck size={13} /> Xong
                    </button>
                    <button
                      type="button"
                      onClick={() => feedback.mutate({ id: item.id, status: "too_hard" })}
                      disabled={feedback.isPending}
                      className="h-[36px] rounded-full border border-line bg-white/90 px-3 text-[12px] font-medium text-warn transition hover:border-warn/40 hover:bg-[#FCF1EB]"
                    >
                      Quá khó
                    </button>
                  </>
                )}
              </>
            ) : (
              item.kind !== "practice" &&
              item.lesson_id && (
                <Link
                  to={`/bai-hoc/${item.lesson_id}`}
                  className="inline-flex h-[34px] items-center gap-1 rounded-full bg-white/85 px-3.5 text-[12px] font-medium text-ink-2 transition hover:bg-brand-soft hover:text-brand-ink"
                >
                  Xem trước <IconArrowRight size={13} />
                </Link>
              )
            )}
          </div>
        </div>
      </div>
    </li>
  );
}

function WeekPlannerPanel({ courseId, plan }: { courseId: number; plan: PlanOut }) {
  const todayISO = localISO(new Date());
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [showAllDays, setShowAllDays] = useState(false);

  const days = plan.days;
  const activeDay: PlanDayOut | undefined =
    days.find((d) => d.day === selectedDay) ?? days[0];
  const budget = plan.goal?.daily_minutes ?? 30;

  if (!activeDay) {
    return (
      <GlassCard className="px-6 py-8 text-center text-[14px] text-muted">
        Lộ trình này đã hết hạn. Bấm <strong>Lập lại</strong> ở phía trên để AI xếp lịch tuần mới.
      </GlassCard>
    );
  }

  const activeParts = shortDayParts(activeDay.day);
  const budgetPct = Math.min(100, Math.round((activeDay.minutes / Math.max(1, budget)) * 100));

  return (
    <GlassCard className="px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-ink">Lịch học 7 ngày</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Chọn từng ngày để tập trung đúng việc cần làm, không bị rối danh sách dài.
          </p>
        </div>
        <div className="liquid-glass-dock inline-flex rounded-full p-1" role="tablist">
          {(
            [
              [false, "Theo từng ngày"],
              [true, "Cả tuần"],
            ] as const
          ).map(([all, label]) => (
            <button
              key={label}
              type="button"
              role="tab"
              aria-selected={showAllDays === all}
              onClick={() => setShowAllDays(all)}
              className={`h-[30px] rounded-full px-3.5 text-[12px] transition ${
                showAllDays === all
                  ? "liquid-glass-thumb font-semibold text-white"
                  : "font-medium text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {/* Thanh chọn 7 ngày kiểu viên thuốc Liquid Glass */}
      {!showAllDays && (
        <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
          {days.map((d) => {
            const p = shortDayParts(d.day);
            const isSelected = d.day === activeDay.day;
            const doneCount = d.items.filter((i) => i.status === "done").length;
            const allDone = d.items.length > 0 && doneCount === d.items.length;
            return (
              <button
                key={d.day}
                type="button"
                onClick={() => setSelectedDay(d.day)}
                aria-pressed={isSelected}
                className={`flex flex-col items-start rounded-[18px] px-3.5 py-2.5 text-left transition ${
                  isSelected
                    ? "liquid-glass-thumb text-white"
                    : "liquid-glass-surface text-ink hover:border-brand/35"
                }`}
              >
                <div className="flex w-full items-center justify-between gap-1">
                  <span
                    className={`text-[12.5px] font-semibold ${isSelected ? "text-white" : "text-ink"}`}
                  >
                    {p.top}
                  </span>
                  {allDone && (
                    <span
                      className={`flex h-4 w-4 items-center justify-center rounded-full ${
                        isSelected ? "bg-white/25 text-white" : "bg-[#E8F4EF] text-ok"
                      }`}
                    >
                      <IconCheck size={10} />
                    </span>
                  )}
                </div>
                <span className={`text-[11px] ${isSelected ? "text-white/80" : "text-muted"}`}>
                  {p.sub} · {d.minutes}p
                </span>
                <div className="mt-2 flex items-center gap-1">
                  {d.items.map((it) => (
                    <span
                      key={it.id}
                      className={`h-1.5 w-4 rounded-full ${
                        isSelected
                          ? it.status === "done"
                            ? "bg-white"
                            : "bg-white/45"
                          : it.status === "done"
                            ? "bg-ok"
                            : it.status === "skipped"
                              ? "bg-warn"
                              : "bg-brand/45"
                      }`}
                    />
                  ))}
                  {d.items.length === 0 && (
                    <span className={`text-[10px] ${isSelected ? "text-white/70" : "text-faint"}`}>
                      Nghỉ
                    </span>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      )}

      {/* Nội dung việc của ngày đang chọn (hoặc cả tuần gọn gàng) */}
      {!showAllDays ? (
        <div className="mt-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-[16px] bg-page/75 px-4 py-2.5">
            <div className="flex items-center gap-2">
              <span className="text-[14px] font-semibold text-ink">
                {activeParts.top} ({activeParts.sub})
              </span>
              <span className="text-[12px] text-muted">· {activeDay.items.length} việc</span>
            </div>
            <div className="flex items-center gap-2.5">
              <span className="text-[12px] font-medium text-ink-2">
                {activeDay.minutes}/{budget} phút
              </span>
              <div className="h-1.5 w-24 overflow-hidden rounded-full bg-white">
                <div
                  className="h-full rounded-full bg-brand transition-all duration-300"
                  style={{ width: `${budgetPct}%` }}
                />
              </div>
            </div>
          </div>

          {activeDay.items.length === 0 ? (
            <p className="rounded-[16px] bg-page/60 px-4 py-6 text-center text-[13px] text-muted">
              Ngày này không có bài tập mới — bạn có thể nghỉ hoặc ôn nhẹ các câu hay sai.
            </p>
          ) : (
            <ul>
              {activeDay.items.map((item, idx) => (
                <TaskTimelineRow
                  key={item.id}
                  courseId={courseId}
                  item={item}
                  index={idx}
                  isLast={idx === activeDay.items.length - 1}
                  canAct={activeDay.day <= todayISO}
                />
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="mt-5 grid gap-4 lg:grid-cols-2">
          {days.map((d) => {
            const p = shortDayParts(d.day);
            const canAct = d.day <= todayISO;
            return (
              <div key={d.day} className="liquid-glass-surface rounded-[20px] p-4">
                <div className="mb-3 flex items-baseline justify-between gap-2">
                  <h3 className="text-[14.5px] font-semibold text-ink">
                    {p.top} <span className="font-normal text-muted">({p.sub})</span>
                  </h3>
                  <span className="text-[11.5px] text-muted">
                    {d.minutes}/{budget} phút
                  </span>
                </div>
                {d.items.length === 0 ? (
                  <p className="text-[12.5px] text-faint">Không có việc.</p>
                ) : (
                  <ul>
                    {d.items.map((item, idx) => (
                      <TaskTimelineRow
                        key={item.id}
                        courseId={courseId}
                        item={item}
                        index={idx}
                        isLast={idx === d.items.length - 1}
                        canAct={canAct}
                      />
                    ))}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      )}
    </GlassCard>
  );
}

/* ---------------- Hàng 3: Bản đồ bài học trong khóa (gom theo chương, có trục nối) ---------------- */

type LessonFilter = "all" | "active" | "done" | "locked";

function CourseRoadmapPanel({ lessons }: { lessons: LessonStateOut[] }) {
  const [filter, setFilter] = useState<LessonFilter>("all");
  const [toggledUnits, setToggledUnits] = useState<Record<string, boolean>>({});

  const counts = useMemo(() => {
    const active = lessons.filter(
      (l) => !l.done && (l.status === "continue" || l.status === "review_urgent" || l.status === "extra_practice")
    ).length;
    const done = lessons.filter((l) => l.done || l.status === "skip_mastered").length;
    const locked = lessons.filter((l) => l.status === "locked").length;
    return { all: lessons.length, active, done, locked };
  }, [lessons]);

  const filtered = useMemo(() => {
    if (filter === "active") {
      return lessons.filter(
        (l) => !l.done && (l.status === "continue" || l.status === "review_urgent" || l.status === "extra_practice")
      );
    }
    if (filter === "done") return lessons.filter((l) => l.done || l.status === "skip_mastered");
    if (filter === "locked") return lessons.filter((l) => l.status === "locked");
    return lessons;
  }, [lessons, filter]);

  // Gom theo chương (giữ thứ tự xuất hiện đầu tiên trong danh sách ưu tiên)
  const units = useMemo(() => {
    const map = new Map<string, LessonStateOut[]>();
    for (const l of filtered) {
      const key = l.unit || "Nội dung khóa học";
      const list = map.get(key) ?? [];
      list.push(l);
      map.set(key, list);
    }
    return [...map.entries()].map(([title, items]) => {
      const hasOpen = items.some((i) => i.status !== "locked");
      const doneInUnit = items.filter((i) => i.done || i.status === "skip_mastered").length;
      const totalMinutes = items.reduce((s, i) => s + (i.minutes ?? 0), 0);
      return { title, items, hasOpen, doneInUnit, totalMinutes };
    });
  }, [filtered]);

  if (lessons.length === 0) return null;

  const isUnitOpen = (unitTitle: string, hasOpen: boolean) => {
    if (filter !== "all") return true;
    return toggledUnits[unitTitle] ?? hasOpen;
  };

  return (
    <GlassCard className="px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-ink">Trình tự bài học trong khóa</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Gom gọn theo chương với trục nối tiến độ; chương chưa mở tự thu gọn để đỡ phải cuộn dài.
          </p>
        </div>

        {/* Bộ lọc viên thuốc Liquid Glass */}
        <div className="liquid-glass-dock inline-flex flex-wrap rounded-full p-1" role="tablist">
          {(
            [
              ["all", `Tất cả (${counts.all})`],
              ["active", `Ưu tiên (${counts.active})`],
              ["done", `Đã xong (${counts.done})`],
              ["locked", `Chưa mở (${counts.locked})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={filter === key}
              onClick={() => setFilter(key)}
              className={`h-[30px] rounded-full px-3 text-[12px] transition ${
                filter === key
                  ? "liquid-glass-thumb font-semibold text-white"
                  : "font-medium text-muted hover:text-ink"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {units.length === 0 ? (
        <p className="mt-4 rounded-[16px] bg-page/60 px-4 py-6 text-center text-[13px] text-muted">
          Không có bài nào trong nhóm lọc này.
        </p>
      ) : (
        <div className="mt-4 space-y-3">
          {units.map((u, unitIdx) => {
            const open = isUnitOpen(u.title, u.hasOpen);
            return (
              <div key={u.title} className="liquid-glass-surface overflow-hidden rounded-[20px]">
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() =>
                    setToggledUnits((prev) => ({ ...prev, [u.title]: !open }))
                  }
                  className="flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition hover:bg-white/55"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[12px] font-semibold ${
                        u.hasOpen
                          ? "bg-brand-soft text-brand-ink"
                          : "bg-page text-muted"
                      }`}
                    >
                      {unitIdx + 1}
                    </span>
                    <div className="min-w-0">
                      <p className="truncate text-[14.5px] font-semibold text-ink">{u.title}</p>
                      <p className="text-[11.5px] text-muted">
                        {u.doneInUnit}/{u.items.length} bài hoàn thành · ~{u.totalMinutes} phút
                        {!u.hasOpen && " · đang chờ vững bài nền"}
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {!u.hasOpen && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-page px-2.5 py-0.5 text-[11px] text-muted">
                        <IconLock size={11} /> Khóa
                      </span>
                    )}
                    <IconChevronDown
                      size={17}
                      className={`text-muted transition-transform duration-200 ${
                        open ? "rotate-180" : ""
                      }`}
                    />
                  </div>
                </button>

                {open && (
                  <ol className="border-t border-line/70 px-4 py-3.5">
                    {u.items.map((l, idx) => {
                      const st = STATUS[l.status];
                      const isLast = idx === u.items.length - 1;
                      const summary = shortLessonReason(l);
                      return (
                        <li key={l.code} className="relative flex gap-3">
                          {/* Trục nối từng bài trong chương */}
                          <div className="flex flex-col items-center pt-1">
                            <span
                              className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-full border text-[11px] font-semibold ${st.orb}`}
                            >
                              {l.done || l.status === "skip_mastered" ? (
                                <IconCheck size={13} />
                              ) : l.status === "locked" ? (
                                <IconLock size={12} />
                              ) : (
                                String(idx + 1).padStart(2, "0")
                              )}
                            </span>
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className={`my-1 w-[2px] flex-1 rounded-full ${st.line}`}
                              />
                            )}
                          </div>

                          {/* Thẻ bài gọn, ít chữ, rõ liên kết */}
                          <div
                            className={`mb-2.5 flex flex-1 flex-wrap items-center justify-between gap-3 rounded-[16px] border px-3.5 py-2.5 transition ${
                              l.status === "continue"
                                ? "border-brand/30 bg-white/95 shadow-xs"
                                : l.status === "locked"
                                  ? "border-line/70 bg-white/55"
                                  : "border-white/90 bg-white/85"
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link
                                  to={l.lesson_id ? `/bai-hoc/${l.lesson_id}` : "#"}
                                  className="text-[14px] font-semibold text-ink transition hover:text-brand-ink"
                                >
                                  {l.title}
                                </Link>
                                <span
                                  className={`rounded-full border px-2 py-0.5 text-[10.5px] font-medium ${st.chip}`}
                                >
                                  {st.label}
                                </span>
                                {l.minutes && (
                                  <span className="text-[11.5px] text-muted">{l.minutes}p</span>
                                )}
                              </div>

                              {summary.prereq ? (
                                <p className="mt-1 text-[12px] text-muted" title={l.reason}>
                                  Cần vững trước:{" "}
                                  <span className="font-medium text-ink-2">{summary.prereq}</span>
                                </p>
                              ) : (
                                summary.text && (
                                  <p
                                    className="mt-1 line-clamp-1 text-[12px] text-muted"
                                    title={l.reason}
                                  >
                                    {summary.text}
                                  </p>
                                )
                              )}
                            </div>

                            {l.lesson_id && (
                              <Link
                                to={`/bai-hoc/${l.lesson_id}`}
                                className={`inline-flex h-[32px] shrink-0 items-center gap-1 rounded-full px-3 text-[12px] font-medium transition ${
                                  l.status === "continue" || l.status === "review_urgent"
                                    ? "bg-ink text-white hover:bg-black"
                                    : "bg-page text-ink-2 hover:bg-brand-soft hover:text-brand-ink"
                                }`}
                              >
                                {l.status === "locked"
                                  ? "Xem trước"
                                  : l.status === "review_urgent"
                                    ? "Ôn ngay"
                                    : l.done
                                      ? "Xem lại"
                                      : "Vào học"}
                                <IconArrowRight size={12} />
                              </Link>
                            )}
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </div>
            );
          })}
        </div>
      )}
    </GlassCard>
  );
}

/* ---------------- Trang Lộ trình học ---------------- */

function PathContent({ courseId }: { courseId: number }) {
  const { data, isPending, error } = usePlan(courseId);
  const goal = useGoal(courseId);
  return (
    <div className="space-y-6">
      {/* Hàng 1: Tổng quan & Mục tiêu (cân bằng chiều cao) */}
      <div className="grid gap-5 xl:grid-cols-[minmax(0,1.45fr)_340px] xl:items-stretch">
        <OverviewPanel courseId={courseId} plan={data} />
        {goal.isPending ? (
          <div className="h-56 animate-pulse rounded-[24px] bg-white/80" />
        ) : (
          <GoalForm
            key={goal.data?.updated_at ?? "new"}
            courseId={courseId}
            goal={goal.data ?? null}
          />
        )}
      </div>

      {isPending && <div className="h-60 animate-pulse rounded-[24px] bg-white/80" />}
      {Boolean(error) && (
        <GlassCard className="px-6 py-10 text-center text-[14px] text-muted">
          {extractApiErrorMessage(error, "Không tải được lộ trình.")}
        </GlassCard>
      )}

      {/* Hàng 2: Lịch 7 ngày dạng thanh chọn ngày (không phải cuộn dài 7 ngày) */}
      {data?.state === "ready" && <WeekPlannerPanel courseId={courseId} plan={data} />}

      {/* Hàng 3: Trình tự bài học gom theo chương có trục nối */}
      {data?.state === "ready" && <CourseRoadmapPanel lessons={data.lessons} />}
    </div>
  );
}

export function LearningPathPage() {
  const picker = useInsightCourse("plan", getPlan);
  return (
    <InsightPageShell
      title="Lộ trình học"
      description="Kế hoạch học cá nhân hóa theo mục tiêu, năng lực và thói quen học của bạn; tự cập nhật sau mỗi phiên nộp bài."
      picker={picker}
    >
      {(course) => <PathContent key={course.id} courseId={course.id} />}
    </InsightPageShell>
  );
}
