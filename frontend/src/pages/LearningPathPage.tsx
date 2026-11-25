import { useState, type FormEvent, type ReactNode } from "react";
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
import { IconCheck } from "../components/Icons";
import { InsightPageShell, RerunButton } from "../components/InsightPage";
import { useInsightCourse } from "../hooks/useInsightCourse";

// Khớp backend app/modules/ai/plan.py
const STATUS: Record<LessonPlanStatus, { label: string; className: string }> = {
  review_urgent: { label: "Ôn gấp", className: "bg-[#FCF1EB] text-warn" },
  continue: { label: "Học tiếp", className: "bg-brand-soft text-brand-ink" },
  extra_practice: { label: "Luyện thêm", className: "bg-sky-soft text-sky" },
  skip_mastered: { label: "Bỏ qua vì đã vững", className: "bg-[#E8F4EF] text-ok" },
  locked: { label: "Chưa mở", className: "bg-page text-muted" },
};

const KIND_LABEL: Record<PlanItemKind, string> = {
  new_lesson: "Học bài mới",
  review: "Ôn lại bài",
  practice: "Luyện tập",
  unit_test: "Kiểm tra chương",
  mock: "Thi thử",
};

const DIFFICULTY_LABEL = { 1: "dễ", 2: "vừa", 3: "khó" } as const;

const REFRESH_NOTE: Record<string, string> = {
  up_to_date: "Chưa có dữ liệu mới kể từ lần lập trước, lộ trình vẫn như cũ.",
  already_pending: "Đang có một lần lập lộ trình chờ chạy.",
  insufficient_data: "Khóa học chưa có bài nào để lập lộ trình.",
};

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-[22px] bg-white ${className}`}>{children}</section>;
}

function localISO(d: Date): string {
  const two = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}`;
}

function dayLabel(day: string): string {
  const today = new Date();
  const tomorrow = new Date(today);
  tomorrow.setDate(today.getDate() + 1);
  if (day === localISO(today)) return "Hôm nay";
  if (day === localISO(tomorrow)) return "Ngày mai";
  const [y, m, d] = day.split("-").map(Number);
  const date = new Date(y, m - 1, d);
  const weekday = date.getDay() === 0 ? "Chủ nhật" : `Thứ ${date.getDay() + 1}`;
  return `${weekday}, ${String(d).padStart(2, "0")}/${String(m).padStart(2, "0")}`;
}

function itemTitle(item: PlanItemOut): string {
  if (item.kind === "practice") {
    const diff = item.difficulty ? ` · câu ${DIFFICULTY_LABEL[item.difficulty]}` : "";
    return `${item.skill_name ?? "Kỹ năng"}${diff}`;
  }
  return item.lesson_title ?? "Bài học";
}

/* ---------------- Tổng quan ---------------- */

function OnTrackBadge({ plan }: { plan: PlanOut }) {
  if (plan.goal && plan.goal.days_left === null) {
    return (
      <span className="rounded-full bg-page px-3 py-1 text-[12px] text-muted">
        Chưa đặt ngày thi
      </span>
    );
  }
  if (plan.on_track === null) return null;
  return plan.on_track ? (
    <span className="rounded-full bg-[#E8F4EF] px-3 py-1 text-[12px] font-medium text-ok">
      Kịp mục tiêu
    </span>
  ) : (
    <span className="rounded-full bg-[#FCF1EB] px-3 py-1 text-[12px] font-medium text-warn">
      Chưa kịp mục tiêu
    </span>
  );
}

function OverviewPanel({ courseId, plan }: { courseId: number; plan: PlanOut | undefined }) {
  const refresh = useRefreshPlan(courseId);
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(plan?.pending) || refresh.isPending;
  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[20px] font-medium text-ink">Lộ trình tuần này</h2>
            {plan?.state === "ready" && <OnTrackBadge plan={plan} />}
          </div>
          <p className="mt-1 text-[12px] text-muted">
            {plan?.generated_at
              ? `Phiên bản ${plan.version} · cập nhật ${formatTime(plan.generated_at)}${
                  plan.source === "fallback"
                    ? " · hệ thống tự lập (AI chưa trả lời được)"
                    : plan.model
                      ? ` · AI ${plan.model}`
                      : ""
                }`
              : "AI đọc mục tiêu, năng lực và cách học của bạn để xếp việc từng ngày."}
          </p>
        </div>
        <RerunButton
          busy={busy}
          idleLabel={plan?.state === "ready" ? "Lập lại" : "Lập lộ trình"}
          busyLabel="Đang lập…"
          onClick={() => refresh.mutate()}
        />
      </div>
      {note && <p className="mt-3 text-[13px] text-muted">{note}</p>}
      {refresh.error && (
        <p className="mt-3 text-[13px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu lập lộ trình.")}
        </p>
      )}
      {plan?.last_failed && !plan.pending && (
        <p className="mt-3 text-[13px] text-warn">
          Lần lập gần nhất không thành công, đang hiện lộ trình trước đó.
        </p>
      )}
      {plan?.state === "ready" && plan.summary && (
        <p className="mt-4 rounded-[16px] bg-brand-tint px-4 py-3 text-[14px] leading-relaxed text-ink-2">
          {plan.summary}
        </p>
      )}
      {plan?.state === "none" && (
        <p className="mt-4 text-[14px] text-muted">
          {plan.pending
            ? "AI đang lập lộ trình đầu tiên, trên máy chỉ có CPU có thể mất vài phút."
            : "Chưa có lộ trình. Đặt mục tiêu ở bên phải rồi bấm Lập lộ trình."}
        </p>
      )}
    </Panel>
  );
}

/* ---------------- Việc trong ngày ---------------- */

function ItemRow({
  courseId,
  item,
  today,
}: {
  courseId: number;
  item: PlanItemOut;
  today: boolean;
}) {
  const navigate = useNavigate();
  const feedback = usePlanItemFeedback(courseId);
  const start = useStartSession();
  const [error, setError] = useState<string | null>(null);
  const done = item.status === "done";
  const skipped = item.status === "skipped";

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
    <li
      className={`rounded-[18px] border px-4 py-3.5 ${
        done ? "border-line bg-page/60" : skipped ? "border-[#F3D9C9]" : "border-line"
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-[12px] text-muted">
            {KIND_LABEL[item.kind]} · {item.minutes} phút
          </p>
          <p
            className={`mt-0.5 text-[15px] font-medium ${done ? "text-muted line-through" : "text-ink"}`}
          >
            {itemTitle(item)}
          </p>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{item.reason}</p>
          {skipped && (
            <p className="mt-1 text-[12px] text-warn">
              Bạn đã báo quá khó, AI sẽ xếp lại lộ trình.
            </p>
          )}
          {error && <p className="mt-1 text-[12px] text-warn">{error}</p>}
        </div>
        {today && (
          <div className="flex flex-wrap items-center gap-2">
            {!done && !skipped && item.kind === "practice" && item.skill_id && (
              <button
                type="button"
                onClick={startPractice}
                disabled={start.isPending}
                className="h-[34px] rounded-full bg-ink px-4 text-[12px] font-medium text-white hover:bg-black disabled:bg-ink/50"
              >
                {start.isPending ? "Đang mở…" : "Bắt đầu"}
              </button>
            )}
            {!done && !skipped && item.kind !== "practice" && item.lesson_id && (
              <Link
                to={`/bai-hoc/${item.lesson_id}`}
                className="inline-flex h-[34px] items-center rounded-full bg-ink px-4 text-[12px] font-medium text-white hover:bg-black"
              >
                Mở bài
              </Link>
            )}
            {done || skipped ? (
              <button
                type="button"
                onClick={() => feedback.mutate({ id: item.id, status: "todo" })}
                disabled={feedback.isPending}
                className="h-[34px] rounded-full px-3 text-[12px] text-muted hover:bg-page"
              >
                Bỏ đánh dấu
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={() => feedback.mutate({ id: item.id, status: "done" })}
                  disabled={feedback.isPending}
                  className="inline-flex h-[34px] items-center gap-1 rounded-full border border-line px-3 text-[12px] text-ink hover:bg-page"
                >
                  <IconCheck size={14} /> Đã xong
                </button>
                <button
                  type="button"
                  onClick={() => feedback.mutate({ id: item.id, status: "too_hard" })}
                  disabled={feedback.isPending}
                  className="h-[34px] rounded-full border border-line px-3 text-[12px] text-warn hover:bg-[#FCF1EB]"
                >
                  Quá khó
                </button>
              </>
            )}
          </div>
        )}
        {done && (
          <span className="rounded-full bg-[#E8F4EF] px-2.5 py-0.5 text-[11px] text-ok">Xong</span>
        )}
      </div>
    </li>
  );
}

function DayBlock({
  courseId,
  day,
  today,
  budget,
}: {
  courseId: number;
  day: PlanDayOut;
  today: boolean;
  budget: number | null;
}) {
  const left = day.items.filter((i) => i.status === "todo").length;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className={`font-medium text-ink ${today ? "text-[17px]" : "text-[15px]"}`}>
          {dayLabel(day.day)}
        </h3>
        <span className="text-[12px] text-muted">
          {day.minutes}
          {budget ? `/${budget}` : ""} phút · còn {left}/{day.items.length} việc
        </span>
      </div>
      <ul className="mt-3 space-y-2.5">
        {day.items.map((item) => (
          <ItemRow key={item.id} courseId={courseId} item={item} today={today} />
        ))}
      </ul>
    </div>
  );
}

function DaysPanel({ courseId, plan }: { courseId: number; plan: PlanOut }) {
  const [showWeek, setShowWeek] = useState(true);
  const todayISO = localISO(new Date());
  const [first, ...rest] = plan.days;
  const budget = plan.goal?.daily_minutes ?? null;
  if (!first) {
    return (
      <Panel className="px-5 py-6 text-[14px] text-muted sm:px-[22px]">
        Lộ trình này đã hết hạn. Bấm Lập lại để AI xếp việc cho những ngày tới.
      </Panel>
    );
  }
  return (
    <Panel className="space-y-6 px-5 py-6 sm:px-[22px]">
      <DayBlock courseId={courseId} day={first} today={first.day <= todayISO} budget={budget} />
      {rest.length > 0 && (
        <div className="border-t border-line pt-5">
          <button
            type="button"
            onClick={() => setShowWeek((v) => !v)}
            className="text-[13px] font-medium text-brand-ink"
          >
            {showWeek ? "Ẩn các ngày sau" : `Xem ${rest.length} ngày tiếp theo`}
          </button>
          {showWeek && (
            <div className="mt-4 space-y-6">
              {rest.map((d) => (
                <DayBlock key={d.day} courseId={courseId} day={d} today={false} budget={budget} />
              ))}
            </div>
          )}
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Mục tiêu ---------------- */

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

  const field =
    "mt-1 h-[40px] w-full rounded-[12px] border border-field bg-white px-3 text-[14px] text-ink outline-none focus:border-brand";
  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <h2 className="text-[18px] font-medium text-ink">Mục tiêu của bạn</h2>
      <p className="mt-1 text-[12px] text-muted">Lưu mục tiêu thì AI lập lại lộ trình.</p>
      <form onSubmit={submit} className="mt-4 space-y-3">
        <label className="block text-[12px] text-muted">
          Ngày thi (để trống nếu chưa có)
          <input
            type="date"
            value={examDate}
            onChange={(e) => setExamDate(e.target.value)}
            className={field}
          />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="block text-[12px] text-muted">
            Phút mỗi ngày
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
          <label className="block text-[12px] text-muted">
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
        <button
          type="submit"
          disabled={save.isPending}
          className="h-[40px] w-full rounded-full bg-brand text-[13px] font-medium text-white hover:bg-brand-deep disabled:bg-brand/50"
        >
          {save.isPending ? "Đang lưu…" : "Lưu và lập lại lộ trình"}
        </button>
        {save.isSuccess && <p className="text-[12px] text-ok">Đã lưu mục tiêu.</p>}
        {save.error && (
          <p className="text-[12px] text-warn">
            {extractApiErrorMessage(save.error, "Không lưu được mục tiêu.")}
          </p>
        )}
      </form>
    </Panel>
  );
}

/* ---------------- Trạng thái từng bài ---------------- */

function LessonsPanel({ lessons }: { lessons: LessonStateOut[] }) {
  if (lessons.length === 0) return null;
  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <h2 className="text-[18px] font-medium text-ink">Từng bài trong khóa</h2>
      <p className="mt-1 text-[12px] text-muted">Theo thứ tự ưu tiên AI đề xuất.</p>
      <ul className="mt-4 space-y-3">
        {lessons.map((l) => (
          <li key={l.code} className="rounded-[16px] border border-line px-4 py-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <Link
                to={l.lesson_id ? `/bai-hoc/${l.lesson_id}` : "#"}
                className="min-w-0 flex-1 text-[14px] font-medium text-ink hover:text-brand-ink"
              >
                {l.title}
              </Link>
              <span
                className={`whitespace-nowrap rounded-full px-2.5 py-0.5 text-[11px] font-medium ${STATUS[l.status].className}`}
              >
                {STATUS[l.status].label}
              </span>
            </div>
            <p className="mt-1 text-[12px] text-muted">
              {[l.unit, l.minutes ? `${l.minutes} phút` : null, l.done ? "đã học" : null]
                .filter(Boolean)
                .join(" · ")}
            </p>
            <p className="mt-1.5 text-[13px] leading-relaxed text-ink-2">{l.reason}</p>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

/* ---------------- Trang ---------------- */

function PathContent({ courseId }: { courseId: number }) {
  const { data, isPending, error } = usePlan(courseId);
  const goal = useGoal(courseId);
  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_362px]">
      <div className="min-w-0 space-y-6">
        <OverviewPanel courseId={courseId} plan={data} />
        {isPending && <div className="h-60 animate-pulse rounded-[22px] bg-white" />}
        {Boolean(error) && (
          <Panel className="px-6 py-10 text-center text-[14px] text-muted">
            {extractApiErrorMessage(error, "Không tải được lộ trình.")}
          </Panel>
        )}
        {data?.state === "ready" && <DaysPanel courseId={courseId} plan={data} />}
      </div>
      <div className="min-w-0 space-y-6">
        {goal.isPending ? (
          <div className="h-60 animate-pulse rounded-[22px] bg-white" />
        ) : (
          <GoalForm key={goal.data?.updated_at ?? "new"} courseId={courseId} goal={goal.data ?? null} />
        )}
        {data?.state === "ready" && <LessonsPanel lessons={data.lessons} />}
      </div>
    </div>
  );
}

export function LearningPathPage() {
  const picker = useInsightCourse("plan", getPlan);
  return (
    <InsightPageShell
      title="Lộ trình học"
      description="Lộ trình cá nhân theo mục tiêu, năng lực và cách học của bạn; cập nhật sau mỗi phiên nộp bài."
      picker={picker}
    >
      {(course) => <PathContent courseId={course.id} />}
    </InsightPageShell>
  );
}
