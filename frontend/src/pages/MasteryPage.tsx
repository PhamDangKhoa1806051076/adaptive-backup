import type { ReactNode } from "react";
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
import { IconArrowRight } from "../components/Icons";
import { InsightPageShell, RerunButton } from "../components/InsightPage";
import { JourneyBar } from "../components/LearningJourney";
import { useInsightCourse } from "../hooks/useInsightCourse";

// Khớp backend app/modules/ai/mastery.py
const LEVELS: {
  key: MasteryLevel;
  label: string;
  range: string;
  className: string;
}[] = [
  {
    key: "attempted",
    label: "Mới làm",
    range: "đúng dưới 50%",
    className: "bg-[#FCF1EB] text-warn",
  },
  {
    key: "familiar",
    label: "Làm quen",
    range: "đúng 50–70%",
    className: "bg-sky-soft text-sky",
  },
  {
    key: "proficient",
    label: "Khá",
    range: "đúng 70–85%",
    className: "bg-brand-soft text-brand-ink",
  },
  {
    key: "mastered",
    label: "Thành thạo",
    range: "đúng từ 85%, ít nhất 10 câu",
    className: "bg-[#E8F4EF] text-ok",
  },
];
const NOT_STARTED = { label: "Chưa học", className: "bg-page text-muted" };

const CONFIDENCE_LABEL: Record<Confidence, string> = {
  high: "Độ tin cậy cao",
  medium: "Độ tin cậy vừa",
  low: "Độ tin cậy thấp",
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
  return <section className={`rounded-[22px] bg-white ${className}`}>{children}</section>;
}

/* ---------------- Từng kỹ năng ---------------- */

function LevelBar({ level }: { level: MasteryLevel }) {
  const filled = LEVELS.findIndex((l) => l.key === level) + 1;
  return (
    <span className="mt-3 grid grid-cols-4 gap-1.5" aria-hidden="true">
      {LEVELS.map((l, i) => (
        <span
          key={l.key}
          className={`h-[5px] rounded-full ${i < filled ? "bg-brand" : "bg-track"}`}
        />
      ))}
    </span>
  );
}

function skillMeta(a: SkillAssessmentOut, stats?: ProfileSkill): string | null {
  if (!stats) {
    return a.level === "not_started" ? "Chưa làm câu nào" : null;
  }
  if (stats.answers <= 0) {
    return "Chưa làm câu nào";
  }
  const base = `${stats.answers} câu · đúng ${percent(stats.correct_rate)}`;
  if (stats.recent_answers > 0 && stats.answers > stats.recent_answers) {
    return `${base} · ${stats.recent_answers} câu gần đây đúng ${percent(stats.recent_correct_rate)}`;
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
  const level = LEVELS.find((l) => l.key === a.level) ?? NOT_STARTED;
  const repeated = (stats?.frequent_wrong_choices ?? []).filter((w) => w.times >= 2).slice(0, 2);
  const meta = skillMeta(a, stats);
  return (
    <article className="rounded-[18px] border border-line px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-[16px] font-medium text-ink">{a.name}</h3>
        <span className={`rounded-full px-3 py-1 text-[12px] font-medium ${level.className}`}>
          {level.label}
        </span>
      </div>
      <LevelBar level={a.level} />
      <p className="mt-3 text-[12px] text-muted">
        {meta ? `${meta} · ` : null}
        <span className="whitespace-nowrap">{CONFIDENCE_LABEL[a.confidence]}</span>
      </p>
      {a.main_error !== "none" && (
        <p className="mt-3 w-fit rounded-full bg-[#FCF1EB] px-3 py-1 text-[12px] text-warn">
          Kiểu lỗi chính: {ERROR_LABEL[a.main_error]}
        </p>
      )}
      <p className="mt-3 text-[14px] leading-relaxed text-ink-2">{a.reason}</p>
      {repeated.length > 0 && (
        <ul className="mt-3 space-y-1.5 rounded-[12px] bg-page px-4 py-3 text-[12px] text-ink-2">
          {repeated.map((w) => (
            <li key={`${w.question}-${w.chosen}`}>
              Hay chọn sai đáp án {w.chosen} ({w.times} lần): {w.why_wrong}
            </li>
          ))}
        </ul>
      )}
      {a.level !== "mastered" && (
        <Link
          to={`/luyen-tap?khoa=${courseId}&ky-nang=${a.skill_id}`}
          className="mt-4 inline-flex h-[34px] items-center gap-2 rounded-full bg-brand-soft px-3.5 text-[12px] font-medium text-brand-ink hover:bg-brand-tint"
        >
          Luyện kỹ năng này <IconArrowRight size={14} />
        </Link>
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
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(data?.pending) || refresh.isPending;
  const stats = new Map(skills.map((s) => [s.skill, s]));

  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-medium text-ink">Đánh giá từng kỹ năng</h2>
          <p className="mt-1 text-[12px] text-muted">
            {data?.generated_at
              ? `Cập nhật ${formatTime(data.generated_at)}${data.model ? ` · AI ${data.model}` : ""}`
              : "AI đọc kết quả làm bài và đánh giá từng kỹ năng."}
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
        {isPending && <div className="h-40 animate-pulse rounded-[18px] bg-page" />}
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
        {data?.state === "ready" && (
          <div className="grid gap-4 lg:grid-cols-2">
            {data.skills.map((a) => (
              <SkillCard key={a.skill_id} a={a} stats={stats.get(a.skill)} courseId={courseId} />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------------- Dự đoán ---------------- */

function hit(p: PredictionOut): boolean {
  return p.actual_percent !== null && p.low <= p.actual_percent && p.actual_percent <= p.high;
}

function PredictionPanel({ data }: { data: MasteryOut | undefined }) {
  const prediction = data?.state === "ready" ? data.prediction : null;
  const history = data?.history ?? [];
  const hits = history.filter(hit).length;

  return (
    <Panel className="space-y-7 px-5 pb-6 pt-6 sm:px-[22px]">
      <div>
        <h2 className="text-[20px] font-medium text-ink">Dự đoán phiên tới</h2>
        <p className="mt-1 text-[12px] text-muted">Phần trăm câu đúng ở phiên luyện tập kế tiếp.</p>
        {prediction && prediction.actual_percent === null ? (
          <>
            <p className="mt-4 text-[34px] font-semibold tracking-[-0.02em] text-brand-ink">
              {prediction.low}–{prediction.high}%
            </p>
            <p className="mt-2 text-[13px] leading-relaxed text-ink-2">{prediction.reason}</p>
          </>
        ) : prediction ? (
          <p className="mt-4 text-[13px] leading-relaxed text-muted">
            {data?.pending
              ? "Đang tạo dự đoán mới cho phiên luyện tập tiếp theo…"
              : `Dự đoán gần nhất (${prediction.low}–${prediction.high}%) đã được đối chiếu với phiên vừa nộp (${prediction.actual_percent}%). Bấm Đánh giá lại để tạo dự đoán mới.`}
          </p>
        ) : (
          <p className="mt-4 text-[13px] text-muted">Chưa có dự đoán.</p>
        )}
      </div>

      <div>
        <h3 className="text-[15px] font-medium text-ink">Dự đoán trước đây</h3>
        {history.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted">
            Khi bạn nộp phiên kế tiếp, kết quả thật sẽ hiện ở đây để so với dự đoán.
          </p>
        ) : (
          <>
            <p className="mt-1 text-[12px] text-muted">
              Trúng {hits}/{history.length} lần gần nhất
            </p>
            <ul className="mt-3 divide-y divide-line">
              {history.map((p, idx) => (
                <li
                  key={`${p.created_at}-${idx}`}
                  className="flex items-center justify-between gap-3 py-2.5 text-[13px]"
                >
                  <span className="text-muted">{formatTime(p.created_at)}</span>
                  <span className="text-ink">
                    {p.low}–{p.high}% → <span className="font-medium">{p.actual_percent}%</span>
                  </span>
                  <span
                    className={`rounded-full px-2.5 py-0.5 text-[11px] ${
                      hit(p) ? "bg-[#E8F4EF] text-ok" : "bg-[#FCF1EB] text-warn"
                    }`}
                  >
                    {hit(p) ? "Trúng" : "Lệch"}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>

      <div>
        <h3 className="text-[15px] font-medium text-ink">Các mức năng lực</h3>
        <ul className="mt-3 space-y-2 text-[12px]">
          {LEVELS.map((l) => (
            <li key={l.key} className="flex items-center gap-3">
              <span
                className={`w-[92px] shrink-0 whitespace-nowrap rounded-full px-2.5 py-0.5 text-center ${l.className}`}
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

/* ---------------- Trang ---------------- */

function MasteryContent({ courseId }: { courseId: number }) {
  const { data, isPending, error } = useMastery(courseId);
  const profile = useProfile(courseId);
  return (
    <div className="space-y-6">
      <JourneyBar current="nang-luc" courseId={courseId} />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_362px]">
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
      description="AI đánh giá từng kỹ năng từ kết quả làm bài và dự đoán phiên tới."
      picker={picker}
    >
      {(course) => <MasteryContent key={course.id} courseId={course.id} />}
    </InsightPageShell>
  );
}
