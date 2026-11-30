import { useMemo, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { getMastery, useMastery, useProfile, useRefreshMastery } from "../api/insights";
import type {
  Confidence,
  MainError,
  MasteryLevel,
  MasteryOut,
  PredictionOut,
  ProfileSkill,
  SkillAssessmentOut,
} from "../api/types";
import { formatTime } from "../components/format";
import { IconArrowRight, IconChevronDown, IconChevronRight, Sparkle } from "../components/Icons";
import { InsightPageShell, RerunButton } from "../components/InsightPage";
import { JourneyBar } from "../components/LearningJourney";
import { LiquidSegmentedTabs } from "../components/LiquidTabs";
import { useInsightCourse } from "../hooks/useInsightCourse";

type SkillFilter = "all" | "weak" | "strong" | "unstarted";

const LEVELS: {
  key: MasteryLevel;
  label: string;
  range: string;
  className: string;
  barColor: string;
}[] = [
  {
    key: "attempted",
    label: "Mới làm",
    range: "đúng dưới 50%",
    className: "bg-[#FCF1EB] text-warn",
    barColor: "bg-warn",
  },
  {
    key: "familiar",
    label: "Làm quen",
    range: "đúng 50–70%",
    className: "bg-sky-soft text-sky",
    barColor: "bg-sky",
  },
  {
    key: "proficient",
    label: "Khá",
    range: "đúng 70–85%",
    className: "bg-brand-soft text-brand-ink",
    barColor: "bg-brand",
  },
  {
    key: "mastered",
    label: "Thành thạo",
    range: "đúng từ 85%, ≥ 10 câu",
    className: "bg-[#E8F4EF] text-ok",
    barColor: "bg-ok",
  },
];
const NOT_STARTED = {
  label: "Chưa học",
  className: "bg-white/80 text-muted",
  barColor: "bg-track",
};

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: "Tin cậy cao",
  medium: "Tin cậy vừa",
  low: "Tin cậy thấp",
  insufficient_data: "Chưa đủ dữ liệu",
};

const ERROR_LABEL: Record<Exclude<MainError, "none">, string> = {
  misconception: "Hiểu sai khái niệm",
  careless: "Bất cẩn",
  guessing: "Đoán mò",
};

const percent = (rate: number | null | undefined) =>
  rate === null || rate === undefined ? "—" : `${Math.round(rate * 100)}%`;

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

/* ---------------- Từng thẻ kỹ năng gọn gàng, phân lớp rõ ---------------- */

function LevelBar({ level }: { level: MasteryLevel }) {
  const idx = LEVELS.findIndex((l) => l.key === level);
  const filled = idx + 1;
  const activeColor = idx >= 0 ? LEVELS[idx].barColor : "bg-brand";
  return (
    <span className="mt-2.5 grid grid-cols-4 gap-1.5" aria-hidden="true">
      {LEVELS.map((l, i) => (
        <span
          key={l.key}
          className={`h-[5px] rounded-full transition-colors ${
            i < filled ? activeColor : "bg-track"
          }`}
        />
      ))}
    </span>
  );
}

function skillMeta(a: SkillAssessmentOut, stats?: ProfileSkill): string {
  if (!stats || stats.answers <= 0) {
    const evAns = a.evidence.answers;
    const evRate = a.evidence.correct_rate;
    if (evAns && evRate !== undefined) {
      return `${evAns} câu · đúng ${percent(evRate)}`;
    }
    return "Chưa làm câu nào";
  }
  const base = `${stats.answers} câu · đúng ${percent(stats.correct_rate)}`;
  if (stats.recent_answers > 0 && stats.answers > stats.recent_answers) {
    return `${base} · gần đây ${percent(stats.recent_correct_rate)}`;
  }
  return base;
}

function SkillCard({
  a,
  stats,
  courseId,
}: {
  a: SkillAssessmentOut;
  stats?: ProfileSkill;
  courseId: number;
}) {
  const [showErrors, setShowErrors] = useState(false);
  const level = LEVELS.find((l) => l.key === a.level) ?? NOT_STARTED;
  const repeated = (stats?.frequent_wrong_choices ?? []).filter((w) => w.times >= 2).slice(0, 2);
  const meta = skillMeta(a, stats);

  return (
    <article className="liquid-glass-surface flex flex-col rounded-[20px] p-4 transition hover:border-brand/35">
      <div className="flex items-start justify-between gap-2.5">
        <h3 className="text-[15px] font-semibold leading-snug text-ink">{a.name}</h3>
        <span
          className={`shrink-0 rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${level.className}`}
        >
          {level.label}
        </span>
      </div>

      <LevelBar level={a.level} />

      <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
        <span>{meta}</span>
        <span>·</span>
        <span>{CONFIDENCE_LABEL[a.confidence]}</span>
        {a.main_error !== "none" && (
          <span className="rounded-full bg-[#FCF1EB] px-2 py-0.5 text-[11px] font-medium text-warn">
            {ERROR_LABEL[a.main_error]}
          </span>
        )}
      </div>

      <p className="mt-2.5 flex-1 text-[13px] leading-relaxed text-ink-2">{a.reason}</p>

      {repeated.length > 0 && (
        <div className="mt-2.5">
          <button
            type="button"
            onClick={() => setShowErrors((v) => !v)}
            className="inline-flex items-center gap-1 text-[11.5px] font-medium text-warn hover:underline"
          >
            {showErrors ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
            {repeated.length} lỗi chọn lặp lại
          </button>
          {showErrors && (
            <ul className="mt-1.5 space-y-1 rounded-[12px] bg-[#FCF1EB]/70 px-3 py-2 text-[11.5px] text-ink-2">
              {repeated.map((w) => (
                <li key={`${w.question}-${w.chosen}`}>
                  Chọn sai <strong>{w.chosen}</strong> ({w.times} lần): {w.why_wrong}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {a.level !== "mastered" && (
        <div className="mt-3.5 pt-1">
          <Link
            to={`/luyen-tap?khoa=${courseId}&ky-nang=${a.skill_id}`}
            className="inline-flex h-[32px] items-center gap-1.5 rounded-full bg-brand-soft px-3.5 text-[12px] font-semibold text-brand-ink transition hover:bg-brand hover:text-white"
          >
            Luyện kỹ năng này <IconArrowRight size={13} />
          </Link>
        </div>
      )}
    </article>
  );
}

const REFRESH_NOTE: Record<string, string> = {
  up_to_date: "Chưa có dữ liệu mới kể từ lần đánh giá trước, kết quả vẫn như cũ.",
  insufficient_data: "Cần làm ít nhất 5 câu ở một kỹ năng để đánh giá năng lực.",
  already_pending: "Đang có một lần đánh giá chờ chạy.",
};

function SkillsPanel({
  courseId,
  data,
  isPending,
  error,
  skills,
}: {
  courseId: number;
  data: MasteryOut | undefined;
  isPending: boolean;
  error: unknown;
  skills: ProfileSkill[];
}) {
  const refresh = useRefreshMastery(courseId);
  const [filter, setFilter] = useState<SkillFilter>("all");
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(data?.pending) || refresh.isPending;
  const stats = useMemo(() => new Map(skills.map((s) => [s.skill, s])), [skills]);

  const allSkills = data?.state === "ready" ? data.skills : [];
  const counts = {
    all: allSkills.length,
    weak: allSkills.filter((s) => s.level === "attempted" || s.level === "familiar").length,
    strong: allSkills.filter((s) => s.level === "proficient" || s.level === "mastered").length,
    unstarted: allSkills.filter((s) => s.level === "not_started").length,
  };

  const visibleSkills = allSkills.filter((s) => {
    if (filter === "weak") return s.level === "attempted" || s.level === "familiar";
    if (filter === "strong") return s.level === "proficient" || s.level === "mastered";
    if (filter === "unstarted") return s.level === "not_started";
    return true;
  });

  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[19px] font-semibold text-ink">Đánh giá từng kỹ năng</h2>
            {data?.model && (
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-ink">
                AI {data.model}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-muted">
            {data?.generated_at
              ? `Cập nhật ${formatTime(data.generated_at)}`
              : "AI đọc kết quả làm bài và phân loại độ vững từng kỹ năng."}
          </p>
        </div>
        <RerunButton
          busy={busy}
          disabled={isPending}
          idleLabel={data?.state === "none" ? "Đánh giá ngay" : "Đánh giá lại"}
          busyLabel="Đang đánh giá…"
          onClick={() => refresh.mutate()}
        />
      </div>

      {data?.state === "ready" && allSkills.length > 0 && (
        <div className="mt-4">
          <LiquidSegmentedTabs
            ariaLabel="Lọc kỹ năng theo mức nắm vững"
            size="sm"
            value={filter}
            onChange={setFilter}
            items={[
              { value: "all", label: "Tất cả", badge: counts.all },
              { value: "weak", label: "Cần củng cố", badge: counts.weak },
              { value: "strong", label: "Khá & Thành thạo", badge: counts.strong },
              { value: "unstarted", label: "Chưa học", badge: counts.unstarted },
            ]}
          />
        </div>
      )}

      {note && <p className="mt-3 text-[13px] text-muted">{note}</p>}
      {refresh.error && (
        <p className="mt-3 text-[13px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu đánh giá.")}
        </p>
      )}
      {data?.last_failed && !data.pending && (
        <p className="mt-3 text-[13px] text-warn">
          {data.state === "ready"
            ? "Lần đánh giá gần nhất không thành công, đang hiện kết quả trước đó."
            : "Lần đánh giá gần nhất không thành công, bạn hãy thử đánh giá lại."}
        </p>
      )}

      <div className="mt-5">
        {isPending && <div className="h-44 animate-pulse rounded-[20px] bg-white/70" />}
        {Boolean(error) && (
          <p className="py-6 text-center text-[14px] text-muted">
            {extractApiErrorMessage(error, "Không tải được đánh giá.")}
          </p>
        )}
        {data?.state === "none" && (
          <p className="py-6 text-center text-[14px] text-muted">
            {data.pending
              ? "Đang đánh giá lần đầu, thường mất dưới một phút."
              : "Chưa có đánh giá. Hệ thống tự đánh giá sau mỗi phiên nộp bài, hoặc bạn bấm Đánh giá ngay."}
          </p>
        )}
        {data?.state === "insufficient_data" && (
          <p className="py-6 text-center text-[14px] text-muted">
            Cần làm ít nhất 5 câu ở một kỹ năng để đánh giá năng lực.
          </p>
        )}
        {data?.state === "ready" &&
          (visibleSkills.length === 0 ? (
            <p className="liquid-glass-surface rounded-[16px] px-4 py-6 text-center text-[13px] text-muted">
              Không có kỹ năng nào thuộc nhóm lọc này.
            </p>
          ) : (
            <div className="grid gap-3.5 md:grid-cols-2">
              {visibleSkills.map((a) => (
                <SkillCard
                  key={a.skill_id}
                  a={a}
                  stats={stats.get(a.skill)}
                  courseId={courseId}
                />
              ))}
            </div>
          ))}
      </div>
    </Panel>
  );
}

/* ---------------- Bảng Dự đoán phiên tới (Liquid Glass) ---------------- */

function hit(p: PredictionOut): boolean {
  return p.actual_percent !== null && p.low <= p.actual_percent && p.actual_percent <= p.high;
}

function PredictionPanel({ data }: { data: MasteryOut | undefined }) {
  const prediction = data?.state === "ready" ? data.prediction : null;
  const history = data?.history ?? [];
  const hits = history.filter(hit).length;

  return (
    <Panel className="space-y-6 p-5 sm:p-6">
      <div>
        <div className="flex items-center gap-2">
          <Sparkle size={16} className="text-brand-ink" />
          <h2 className="text-[18px] font-semibold text-ink">Dự đoán phiên tới</h2>
        </div>
        <p className="mt-1 text-[12px] text-muted">Khoảng % câu đúng dự kiến cho lần luyện kế tiếp.</p>

        {prediction && prediction.actual_percent === null ? (
          <div className="liquid-glass-banner mt-4 rounded-[18px] p-4">
            <p className="text-[32px] font-bold leading-none tracking-[-0.02em] text-brand-ink">
              {prediction.low}–{prediction.high}%
            </p>
            <div className="relative mt-3 h-[8px] overflow-hidden rounded-full bg-white/80">
              <span
                className="absolute inset-y-0 rounded-full bg-brand"
                style={{
                  left: `${prediction.low}%`,
                  width: `${Math.max(4, prediction.high - prediction.low)}%`,
                }}
              />
            </div>
            <div className="mt-1 flex justify-between text-[10px] text-muted">
              <span>0%</span>
              <span>50%</span>
              <span>100%</span>
            </div>
            <p className="mt-3 text-[12.5px] leading-relaxed text-ink-2">{prediction.reason}</p>
          </div>
        ) : prediction ? (
          <p className="mt-4 text-[13px] leading-relaxed text-muted">
            {data?.pending
              ? "Đang tạo dự đoán mới cho phiên luyện tập tiếp theo…"
              : `Dự đoán gần nhất (${prediction.low}–${prediction.high}%) đã đối chiếu với phiên vừa nộp (${prediction.actual_percent}%).`}
          </p>
        ) : (
          <p className="mt-4 text-[13px] text-muted">Chưa có dự đoán.</p>
        )}
      </div>

      <div className="border-t border-line/75 pt-5">
        <div className="flex items-baseline justify-between gap-2">
          <h3 className="text-[15px] font-semibold text-ink">Đối chiếu các lần trước</h3>
          {history.length > 0 && (
            <span className="rounded-full bg-[#E8F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-ok">
              Trúng {hits}/{history.length}
            </span>
          )}
        </div>
        {history.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted">
            Khi bạn nộp phiên kế tiếp, kết quả thật sẽ tự đối chiếu tại đây.
          </p>
        ) : (
          <ul className="mt-3 space-y-2">
            {history.map((p, idx) => (
              <li
                key={`${p.created_at}-${idx}`}
                className="liquid-glass-surface flex items-center justify-between gap-2 rounded-[14px] px-3 py-2 text-[12.5px]"
              >
                <span className="text-muted">{formatTime(p.created_at)}</span>
                <span className="font-medium text-ink">
                  {p.low}–{p.high}% → <strong>{p.actual_percent}%</strong>
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${
                    hit(p) ? "bg-[#E8F4EF] text-ok" : "bg-[#FCF1EB] text-warn"
                  }`}
                >
                  {hit(p) ? "Trúng" : "Lệch"}
                </span>
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="border-t border-line/75 pt-5">
        <h3 className="text-[14px] font-semibold text-ink">Thang phân mức</h3>
        <ul className="mt-2.5 space-y-2 text-[12px]">
          {LEVELS.map((l) => (
            <li key={l.key} className="flex items-center gap-2.5">
              <span
                className={`w-[86px] shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-center text-[11px] font-semibold ${l.className}`}
              >
                {l.label}
              </span>
              <span className="text-muted">{l.range}</span>
            </li>
          ))}
        </ul>
      </div>
    </Panel>
  );
}

/* ---------------- Nội dung trang Năng lực ---------------- */

const LEVEL_SCORE: Record<MasteryLevel, number> = {
  not_started: 0,
  attempted: 35,
  familiar: 60,
  proficient: 80,
  mastered: 95,
};

function MasteryContent({ courseId }: { courseId: number }) {
  const { data, isPending, error } = useMastery(courseId);
  const profile = useProfile(courseId);

  const summary = useMemo(() => {
    const list = data?.state === "ready" ? data.skills : [];
    const assessed = list.filter((s) => s.level !== "not_started");
    const avg =
      assessed.length > 0
        ? Math.round(
            assessed.reduce((sum, s) => sum + LEVEL_SCORE[s.level], 0) / assessed.length
          )
        : null;
    const strong = list.filter((s) => s.level === "proficient" || s.level === "mastered").length;
    const weak = list.filter((s) => s.level === "attempted" || s.level === "familiar").length;
    return { total: list.length, avg, strong, weak };
  }, [data]);

  return (
    <div className="space-y-5">
      <JourneyBar current="nang-luc" courseId={courseId} />

      {data?.state === "ready" && (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <div className="liquid-glass-card rounded-[20px] px-4 py-3.5">
            <p className="text-[22px] font-semibold text-brand-ink">
              {summary.avg !== null ? `${summary.avg}/100` : "—"}
            </p>
            <p className="mt-1 text-[12px] text-muted">Điểm năng lực ước tính</p>
          </div>
          <div className="liquid-glass-card rounded-[20px] px-4 py-3.5">
            <p className="text-[22px] font-semibold text-ok">
              {summary.strong}/{summary.total}
            </p>
            <p className="mt-1 text-[12px] text-muted">Kỹ năng Khá &amp; Thành thạo</p>
          </div>
          <div className="liquid-glass-card rounded-[20px] px-4 py-3.5">
            <p className="text-[22px] font-semibold text-warn">{summary.weak}</p>
            <p className="mt-1 text-[12px] text-muted">Kỹ năng cần củng cố thêm</p>
          </div>
          <div className="liquid-glass-card rounded-[20px] px-4 py-3.5">
            <p className="text-[22px] font-semibold text-ink">
              {data.prediction ? `${data.prediction.low}–${data.prediction.high}%` : "—"}
            </p>
            <p className="mt-1 text-[12px] text-muted">Dự đoán đúng phiên tới</p>
          </div>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_350px]">
        <div className="min-w-0">
          <SkillsPanel
            courseId={courseId}
            data={data}
            isPending={isPending}
            error={error}
            skills={profile.data?.skills ?? []}
          />
        </div>
        <div className="min-w-0">
          <PredictionPanel data={data} />
        </div>
      </div>
    </div>
  );
}

export function MasteryPage() {
  const picker = useInsightCourse("mastery", getMastery);
  return (
    <InsightPageShell
      title="Năng lực"
      description="AI đánh giá từng kỹ năng từ kết quả làm bài, lọc rõ kỹ năng cần củng cố và dự đoán phiên tới."
      picker={picker}
    >
      {(course) => <MasteryContent key={course.id} courseId={course.id} />}
    </InsightPageShell>
  );
}
