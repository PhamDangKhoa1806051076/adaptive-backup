import { useQueries } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useCourses } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import {
  getBehaviorAnalysis,
  useBehaviorAnalysis,
  useInsightFeedback,
  useProfile,
  useRefreshBehavior,
} from "../api/insights";
import type {
  BehaviorAnalysisOut,
  CourseOut,
  DayPart,
  FeedbackReason,
  InsightOut,
  InsightSeverity,
  LearnerProfileOut,
  ProfileSession,
} from "../api/types";
import { IconRefresh } from "../components/Icons";
import { JourneyBar } from "../components/LearningJourney";

const KIND_LABEL: Record<string, string> = {
  cramming: "Học dồn",
  rushing: "Làm vội",
  guessing: "Đoán mò",
  abandoning: "Hay bỏ dở",
  skipping_video: "Xem video chưa hết",
  irregular: "Học thất thường",
  distracted: "Hay xao nhãng",
  slow_pace: "Làm chậm",
  inactive: "Lâu chưa học",
  other: "Điểm cần chú ý",
};

const SEVERITY: Record<InsightSeverity, { label: string; className: string }> = {
  high: { label: "Mức cao", className: "bg-[#FCF1EB] text-warn" },
  medium: { label: "Mức vừa", className: "bg-brand-soft text-brand-ink" },
  low: { label: "Mức thấp", className: "bg-sky-soft text-sky" },
};

type Format = "pct" | "sec" | "num" | "times" | "days";

const METRICS: Record<string, { label: string; format: Format }> = {
  "behavior.rapid_guess_rate": { label: "Trả lời quá nhanh", format: "pct" },
  "behavior.median_answer_sec": { label: "Thời gian mỗi câu", format: "sec" },
  "behavior.median_answer_sec_standalone": { label: "Thời gian mỗi câu đơn", format: "sec" },
  "behavior.median_answer_sec_passage": { label: "Thời gian mỗi câu theo đoạn", format: "sec" },
  "behavior.overall_correct_rate": { label: "Tỉ lệ đúng", format: "pct" },
  "behavior.abandon_rate_30d": { label: "Phiên bỏ dở", format: "pct" },
  "behavior.finished_sessions": { label: "Số phiên đã làm", format: "num" },
  "behavior.practice_sessions": { label: "Số phiên luyện tập", format: "num" },
  "behavior.lesson_focus_lost_per_view": { label: "Rời tab mỗi lần xem bài", format: "num" },
  "behavior.lesson_idle_per_view": { label: "Treo máy mỗi lần xem bài", format: "num" },
  "behavior.left_lessons": { label: "Bài rời đi khi chưa xem hết", format: "num" },
  "behavior.video_seeks": { label: "Lần tua video", format: "times" },
  "behavior.late_session.first_half_rapid_rate": {
    label: "Trả lời quá nhanh nửa đầu phiên",
    format: "pct",
  },
  "behavior.late_session.second_half_rapid_rate": {
    label: "Trả lời quá nhanh nửa cuối phiên",
    format: "pct",
  },
  "behavior.answer_change_rate": { label: "Đổi đáp án", format: "pct" },
  "behavior.hint_rate": { label: "Dùng gợi ý", format: "pct" },
  "behavior.skip_rate": { label: "Bỏ qua câu", format: "pct" },
  "behavior.focus_lost_per_session": { label: "Rời tab mỗi phiên", format: "num" },
  "behavior.idle_per_session": { label: "Treo máy mỗi phiên", format: "num" },
  "behavior.lesson_focus_lost": { label: "Rời tab khi xem bài", format: "times" },
  "behavior.lesson_idle": { label: "Treo máy khi xem bài", format: "times" },
  "behavior.late_night_share": { label: "Câu làm lúc khuya", format: "pct" },
  "activity.sessions.abandon_rate": { label: "Phiên bỏ dở", format: "pct" },
  "activity.days_since_last_active": { label: "Số ngày chưa học", format: "days" },
  "activity.active_days_7d": { label: "Ngày học trong 7 ngày", format: "days" },
  "activity.active_days_30d": { label: "Ngày học trong 30 ngày", format: "days" },
  "activity.sessions_7d": { label: "Phiên trong 7 ngày", format: "num" },
  "activity.max_day_share_7d": { label: "Thời gian dồn vào một ngày", format: "pct" },
  "activity.max_day_minutes_7d": { label: "Phút học ngày nhiều nhất", format: "num" },
  "activity.returned_after_gap_days": { label: "Vừa quay lại sau", format: "days" },
  "goal.days_left": { label: "Số ngày tới kỳ thi", format: "days" },
  "goal.daily_minutes": { label: "Mục tiêu phút mỗi ngày", format: "num" },
};

// Chỉ số so tuần (week.<tên>.prev/now) dùng tên ngắn ở backend
const WEEK_METRIC: Record<string, string> = {
  rapid_guess_rate: "behavior.rapid_guess_rate",
  abandon_rate: "behavior.abandon_rate_30d",
  skip_rate: "behavior.skip_rate",
  hint_rate: "behavior.hint_rate",
  answer_change_rate: "behavior.answer_change_rate",
  focus_lost_per_session: "behavior.focus_lost_per_session",
};

const REASONS: { code: FeedbackReason; label: string }[] = [
  { code: "not_true", label: "Không đúng với mình" },
  { code: "already_fixed", label: "Mình đã sửa rồi" },
  { code: "special_reason", label: "Có lý do riêng" },
  { code: "unclear", label: "Chưa hiểu nhận định" },
];

const DAY_PARTS: { key: DayPart; label: string; hours: string }[] = [
  { key: "sang", label: "Sáng", hours: "5–12h" },
  { key: "chieu", label: "Chiều", hours: "12–18h" },
  { key: "toi", label: "Tối", hours: "18–23h" },
  { key: "khuya", label: "Khuya", hours: "23–5h" },
];

const MODE_LABEL: Record<string, string> = {
  lesson_exercise: "Bài tập theo bài",
  practice: "Luyện tập",
  unit_test: "Kiểm tra chương",
  mock: "Thi thử",
  placement: "Kiểm tra đầu vào",
};

const END_LABEL: Record<ProfileSession["end"], { label: string; className: string }> = {
  submitted: { label: "Nộp bài", className: "bg-[#E8F4EF] text-ok" },
  abandoned: { label: "Bỏ dở", className: "bg-[#FCF1EB] text-warn" },
  timeout: { label: "Bỏ quên", className: "bg-[#FCF1EB] text-warn" },
  open: { label: "Đang làm", className: "bg-page text-muted" },
};

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function formatValue(value: number | null | undefined, format: Format): string {
  if (value === null || value === undefined) {
    return "—";
  }
  switch (format) {
    case "pct":
      return `${number.format(value * 100)}%`;
    case "sec":
      return `${number.format(value)} giây`;
    case "times":
      return `${number.format(value)} lần`;
    case "days":
      return `${number.format(value)} ngày`;
    default:
      return number.format(value);
  }
}

interface Names {
  lessons: Map<string, string>;
  skills: Map<string, string>;
}

/** Nhãn và giá trị dễ đọc cho một chỉ số trong evidence. */
function describeMetric(key: string, value: number, names: Names): { label: string; value: string } {
  const video = /^lessons\.(.+)\.watched_percent$/.exec(key);
  if (video) {
    return {
      label: `Đã xem video "${names.lessons.get(video[1]) ?? video[1]}"`,
      value: `${number.format(value)}%`,
    };
  }
  const skill = /^skills\.(.+)\.(correct_rate|rapid_guess_rate)$/.exec(key);
  if (skill) {
    const what = skill[2] === "correct_rate" ? "Đúng" : "Trả lời quá nhanh";
    return {
      label: `${what} ở ${names.skills.get(skill[1]) ?? skill[1]}`,
      value: formatValue(value, "pct"),
    };
  }
  const week = /^week\.(.+)\.(prev|now)$/.exec(key);
  if (week) {
    const base = METRICS[WEEK_METRIC[week[1]] ?? ""];
    const when = week[2] === "now" ? "tuần này" : "tuần trước";
    return base
      ? { label: `${base.label} ${when}`, value: formatValue(value, base.format) }
      : { label: `${week[1]} ${when}`, value: number.format(value) };
  }
  const known = METRICS[key];
  return known
    ? { label: known.label, value: formatValue(value, known.format) }
    : { label: key, value: number.format(value) };
}

function formatTime(iso: string): string {
  const d = new Date(iso);
  const two = (n: number) => String(n).padStart(2, "0");
  return `${two(d.getHours())}:${two(d.getMinutes())} ${two(d.getDate())}/${two(d.getMonth() + 1)}`;
}

function formatDay(isoDate: string): string {
  const [, m, d] = isoDate.split("-");
  return `${d}/${m}`;
}

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-[22px] bg-white ${className}`}>{children}</section>;
}

/* ---------------- Nhận xét ---------------- */

function Feedback({ insight, courseId }: { insight: InsightOut; courseId: number | undefined }) {
  const feedback = useInsightFeedback(courseId);
  const [asking, setAsking] = useState(false);
  const send = (data: Parameters<typeof feedback.mutate>[0]["data"]) => {
    feedback.mutate({ id: insight.id, data }, { onSuccess: () => setAsking(false) });
  };
  const button =
    "h-[32px] rounded-full px-3 text-[12px] transition disabled:cursor-not-allowed disabled:opacity-50";

  if (insight.user_feedback && !asking) {
    const reason = REASONS.find((r) => r.code === insight.feedback_reason_code);
    return (
      <p className="mt-3 text-[12px] text-muted">
        {insight.user_feedback === "agree"
          ? "Bạn đã xác nhận nhận định này đúng."
          : `Bạn thấy nhận định này chưa đúng${reason ? ` (${reason.label.toLowerCase()})` : ""}. Lần phân tích sau AI sẽ xem lại.`}{" "}
        <button type="button" onClick={() => setAsking(true)} className="text-brand-ink underline">
          Đổi ý
        </button>
      </p>
    );
  }
  return (
    <div className="mt-3">
      {asking ? (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">Vì sao chưa đúng?</span>
          {REASONS.map((r) => (
            <button
              key={r.code}
              type="button"
              disabled={feedback.isPending}
              onClick={() => send({ feedback: "disagree", reason_code: r.code })}
              className={`${button} bg-page text-ink hover:bg-brand-soft`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAsking(false)}
            className={`${button} text-muted hover:text-ink`}
          >
            Thôi
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-muted">Nhận định này có đúng với bạn không?</span>
          <button
            type="button"
            disabled={feedback.isPending}
            onClick={() => send({ feedback: "agree" })}
            className={`${button} bg-[#E8F4EF] text-ok hover:brightness-95`}
          >
            Đúng với mình
          </button>
          <button
            type="button"
            disabled={feedback.isPending}
            onClick={() => setAsking(true)}
            className={`${button} bg-page text-ink hover:bg-brand-soft`}
          >
            Chưa đúng
          </button>
        </div>
      )}
      {feedback.error && (
        <p className="mt-2 text-[12px] text-warn">
          {extractApiErrorMessage(feedback.error, "Không gửi được phản hồi.")}
        </p>
      )}
    </div>
  );
}

function InsightCard({
  insight,
  names,
  courseId,
}: {
  insight: InsightOut;
  names: Names;
  courseId: number | undefined;
}) {
  const severity = SEVERITY[insight.severity] ?? SEVERITY.medium;
  return (
    <article className="rounded-[18px] border border-line px-5 py-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="text-[16px] font-medium text-ink">
          {KIND_LABEL[insight.kind] ?? KIND_LABEL.other}
        </h3>
        <span className={`eyebrow rounded-full px-2.5 py-1 text-[10px] ${severity.className}`}>
          {severity.label}
        </span>
      </div>
      <p className="mt-2 text-[14px] leading-relaxed text-ink-2">{insight.summary}</p>
      {(insight.cause || insight.impact) && (
        <dl className="mt-3 space-y-1.5 text-[13px] leading-relaxed">
          {insight.cause && (
            <div>
              <dt className="inline font-medium text-ink">Nguyên nhân có thể: </dt>
              <dd className="inline text-ink-2">{insight.cause}</dd>
            </div>
          )}
          {insight.impact && (
            <div>
              <dt className="inline font-medium text-ink">Ảnh hưởng: </dt>
              <dd className="inline text-ink-2">{insight.impact}</dd>
            </div>
          )}
        </dl>
      )}
      {insight.suggestion && (
        <p className="mt-3 rounded-[12px] bg-brand-tint px-4 py-3 text-[13px] leading-relaxed text-ink">
          <span className="font-medium text-brand-ink">Gợi ý: </span>
          {insight.suggestion}
        </p>
      )}
      <ul className="mt-3 flex flex-wrap gap-2" aria-label="Số liệu dẫn chứng">
        {Object.entries(insight.evidence).map(([key, value]) => {
          const m = describeMetric(key, value, names);
          return (
            <li key={key} className="rounded-full bg-page px-3 py-1 text-[12px] text-muted">
              {m.label} <span className="font-medium text-ink">{m.value}</span>
            </li>
          );
        })}
      </ul>
      <Feedback insight={insight} courseId={courseId} />
    </article>
  );
}

function InactivityAlert({ alert }: { alert: NonNullable<BehaviorAnalysisOut["inactivity_alert"]> }) {
  const severity = SEVERITY[alert.severity] ?? SEVERITY.medium;
  return (
    <div className="rounded-[18px] bg-[#FCF1EB] px-5 py-4">
      <div className="flex flex-wrap items-center gap-2.5">
        <h3 className="text-[15px] font-medium text-ink">{KIND_LABEL.inactive}</h3>
        <span className={`eyebrow rounded-full bg-white px-2.5 py-1 text-[10px] ${severity.className}`}>
          {severity.label}
        </span>
      </div>
      <p className="mt-1.5 text-[14px] leading-relaxed text-ink-2">{alert.message}</p>
      <p className="mt-1.5 text-[13px] leading-relaxed text-ink">
        <span className="font-medium text-brand-ink">Gợi ý: </span>
        {alert.suggestion}
      </p>
    </div>
  );
}

function Changes({ changes }: { changes: BehaviorAnalysisOut["changes"] }) {
  const tone = { improved: "text-ok", worsened: "text-warn" } as const;
  return (
    <div className="rounded-[14px] bg-page px-4 py-3">
      <p className="text-[12px] font-medium text-ink">So với tuần trước</p>
      <ul className="mt-1.5 space-y-1 text-[13px]">
        {changes.map((c) => (
          <li key={c.metric} className={c.direction ? tone[c.direction] : "text-ink-2"}>
            {c.text}
            {c.direction === "improved" && " (tốt hơn)"}
            {c.direction === "worsened" && " (kém hơn)"}
          </li>
        ))}
      </ul>
    </div>
  );
}

function SetAside({ analysis }: { analysis: BehaviorAnalysisOut }) {
  if (analysis.dismissed_signals.length === 0 && analysis.deferred.length === 0) {
    return null;
  }
  return (
    <div className="rounded-[14px] border border-dashed border-line px-4 py-3 text-[13px]">
      {analysis.dismissed_signals.length > 0 && (
        <>
          <p className="font-medium text-ink">Số liệu đáng ngờ nhưng AI thấy không phải vấn đề</p>
          <ul className="mt-1.5 space-y-1 text-ink-2">
            {analysis.dismissed_signals.map((d) => (
              <li key={d.kind}>
                <span className="font-medium">{KIND_LABEL[d.kind] ?? d.kind}:</span> {d.reason}
              </li>
            ))}
          </ul>
        </>
      )}
      {analysis.deferred.length > 0 && (
        <p className={`text-muted ${analysis.dismissed_signals.length > 0 ? "mt-2" : ""}`}>
          Để lần sau: {analysis.deferred.map((k) => KIND_LABEL[k] ?? k).join(", ")}.
        </p>
      )}
    </div>
  );
}

function AnalysisBody({
  analysis,
  names,
  courseId,
}: {
  analysis: BehaviorAnalysisOut;
  names: Names;
  courseId: number | undefined;
}) {
  const alert = analysis.inactivity_alert && <InactivityAlert alert={analysis.inactivity_alert} />;
  if (analysis.state === "none") {
    return (
      <div className="space-y-4">
        {alert}
        <p className="py-6 text-center text-[14px] text-muted">
          {analysis.pending
            ? "Đang phân tích lần đầu. AI chạy trên máy nên có thể mất vài phút, trang tự cập nhật khi xong."
            : "Chưa có nhận xét. Hệ thống tự phân tích sau mỗi phiên làm bài, hoặc bạn bấm Phân tích ngay."}
        </p>
      </div>
    );
  }
  if (analysis.state === "insufficient_data") {
    return (
      <div className="space-y-4">
        {alert}
        <p className="py-6 text-center text-[14px] text-muted">
          Cần ít nhất {analysis.min_answers} câu trả lời trong 30 ngày để nhận xét cách học. Bạn
          đã trả lời {analysis.answers_count} câu.
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-4">
      {alert}
      {analysis.summary && (
        <p className="text-[15px] leading-relaxed text-ink">{analysis.summary}</p>
      )}
      {analysis.changes.length > 0 && <Changes changes={analysis.changes} />}
      {analysis.insights.length === 0 ? (
        <p className="rounded-[14px] bg-page px-4 py-3 text-[13px] text-muted">
          Không thấy vấn đề nào đáng chú ý trong cách học.
        </p>
      ) : (
        analysis.insights.map((insight) => (
          <InsightCard key={insight.id} insight={insight} names={names} courseId={courseId} />
        ))
      )}
      <SetAside analysis={analysis} />
    </div>
  );
}

const REFRESH_NOTE: Record<string, string> = {
  up_to_date: "Chưa có dữ liệu mới kể từ lần phân tích trước, kết quả vẫn như cũ.",
  insufficient_data: "Chưa đủ câu trả lời để phân tích.",
  already_pending: "Đang có một lần phân tích chờ chạy.",
};

function AnalysisPanel({
  courseId,
  profile,
}: {
  courseId: number | undefined;
  profile: LearnerProfileOut | undefined;
}) {
  const { data, isPending, error } = useBehaviorAnalysis(courseId);
  const refresh = useRefreshBehavior(courseId);
  const names: Names = {
    lessons: new Map((profile?.lessons ?? []).map((l) => [l.lesson, l.title])),
    skills: new Map((profile?.skills ?? []).map((x) => [x.skill, x.name])),
  };
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(data?.pending) || refresh.isPending;

  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-[20px] font-medium text-ink">Nhận xét về cách học</h2>
          <p className="mt-1 text-[12px] text-muted">
            {data?.generated_at
              ? `Cập nhật ${formatTime(data.generated_at)}${data.model ? ` · AI ${data.model}` : ""}`
              : "AI đọc số liệu của bạn và nhận xét."}
          </p>
        </div>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={courseId === undefined || busy}
          className="inline-flex h-[40px] items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/50"
        >
          <IconRefresh size={16} className={busy ? "animate-spin" : ""} />
          {busy ? "Đang phân tích…" : data?.state === "none" ? "Phân tích ngay" : "Phân tích lại"}
        </button>
      </div>

      {note && <p className="mt-3 text-[13px] text-muted">{note}</p>}
      {refresh.error && (
        <p className="mt-3 text-[13px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu phân tích.")}
        </p>
      )}
      {data?.last_failed && !data.pending && (
        <p className="mt-3 text-[13px] text-warn">
          Lần phân tích gần nhất không thành công, đang hiện kết quả trước đó.
        </p>
      )}

      <div className="mt-5">
        {isPending && courseId !== undefined && (
          <div className="h-40 animate-pulse rounded-[18px] bg-page" />
        )}
        {error && (
          <p className="py-6 text-center text-[14px] text-muted">
            {extractApiErrorMessage(error, "Không tải được nhận xét.")}
          </p>
        )}
        {data && (
          <AnalysisBody analysis={data} names={names} courseId={courseId} />
        )}
      </div>
    </Panel>
  );
}

/* ---------------- Phiên gần đây ---------------- */

function RecentSessions({ sessions }: { sessions: ProfileSession[] }) {
  return (
    <Panel className="px-5 py-6 sm:px-[22px]">
      <h2 className="text-[20px] font-medium text-ink">Phiên làm bài gần đây</h2>
      {sessions.length === 0 ? (
        <p className="mt-4 text-[13px] text-muted">Chưa có phiên làm bài nào.</p>
      ) : (
        <div className="mt-4">
          <div className="hidden grid-cols-[64px_1.4fr_1fr_0.9fr_0.6fr_0.8fr] gap-3 border-b border-line pb-2.5 text-[10px] font-medium uppercase tracking-[0.04em] text-muted sm:grid">
            <span>Ngày</span>
            <span>Loại</span>
            <span>Kết thúc</span>
            <span>Đã làm</span>
            <span>Đúng</span>
            <span>Thời gian</span>
          </div>
          <ul className="divide-y divide-line">
            {sessions.map((s, i) => {
              const end = END_LABEL[s.end] ?? END_LABEL.open;
              return (
                <li
                  key={`${s.date}-${i}`}
                  className="grid grid-cols-[64px_1fr_auto] items-center gap-3 py-3 text-[13px] text-ink sm:grid-cols-[64px_1.4fr_1fr_0.9fr_0.6fr_0.8fr]"
                >
                  <span className="text-muted">{formatDay(s.date)}</span>
                  <span className="truncate">{MODE_LABEL[s.mode] ?? s.mode}</span>
                  <span>
                    <span className={`rounded-full px-2.5 py-1 text-[11px] ${end.className}`}>
                      {end.label}
                    </span>
                  </span>
                  <span className="col-start-2 text-muted sm:col-start-auto sm:text-ink">
                    {s.answered}/{s.total} câu
                  </span>
                  <span className="text-muted sm:text-ink">{s.correct} đúng</span>
                  <span className="hidden sm:inline">{number.format(s.active_min)} phút</span>
                </li>
              );
            })}
          </ul>
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Số liệu ghi nhận ---------------- */

function Tile({ value, label }: { value: string; label: string }) {
  return (
    <div className="rounded-[16px] bg-page px-4 py-3.5">
      <p className="text-[20px] font-medium text-ink">{value}</p>
      <p className="mt-1 text-[12px] text-muted">{label}</p>
    </div>
  );
}

function Bar({
  label,
  value,
  percent,
  flagged,
}: {
  label: string;
  value: string;
  percent: number;
  flagged?: boolean;
}) {
  return (
    <div>
      <div className="flex justify-between gap-3 text-[12px]">
        <span className="truncate text-ink">{label}</span>
        <span className={flagged ? "font-medium text-warn" : "text-muted"}>{value}</span>
      </div>
      <span className="mt-1.5 block h-[5px] overflow-hidden rounded-full bg-track">
        <span
          className={`block h-full rounded-full ${flagged ? "bg-warn" : "bg-brand"}`}
          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
        />
      </span>
    </div>
  );
}

function SubHeading({ children }: { children: ReactNode }) {
  return <h3 className="text-[15px] font-medium text-ink">{children}</h3>;
}

function ObservedPanel({
  profile,
  flagged,
}: {
  profile: LearnerProfileOut;
  /** Các chỉ số AI đã dẫn làm bằng chứng: tô màu để thấy chỗ đáng chú ý */
  flagged: Set<string>;
}) {
  const { activity, behavior } = profile;
  const rates: { key: string; label: string; value: number | null }[] = [
    { key: "behavior.rapid_guess_rate", label: "Trả lời quá nhanh", value: behavior.rapid_guess_rate },
    { key: "behavior.answer_change_rate", label: "Đổi đáp án", value: behavior.answer_change_rate },
    { key: "behavior.hint_rate", label: "Dùng gợi ý", value: behavior.hint_rate },
    { key: "behavior.skip_rate", label: "Bỏ qua câu", value: behavior.skip_rate },
    {
      key: "activity.sessions.abandon_rate",
      label: "Phiên bỏ dở",
      value: activity.sessions.abandon_rate,
    },
  ];
  const dayMax = Math.max(1, ...DAY_PARTS.map((d) => behavior.time_of_day[d.key] ?? 0));
  const openedLessons = profile.lessons.filter((l) => l.watched_percent !== null);

  return (
    <Panel className="space-y-7 px-5 pb-6 pt-6 sm:px-[22px]">
      <div>
        <h2 className="text-[20px] font-medium text-ink">Số liệu ghi nhận</h2>
        <p className="mt-1 text-[12px] text-muted">Hệ thống tự ghi khi bạn học và làm bài.</p>
        <div className="mt-4 grid grid-cols-2 gap-3">
          <Tile value={`${activity.active_days_7d}/7`} label="ngày học tuần này" />
          <Tile value={`${activity.study_minutes_7d}`} label="phút học tuần này" />
          <Tile
            value={`${activity.sessions.submitted}/${activity.sessions.total}`}
            label="phiên đã nộp bài"
          />
          <Tile
            value={formatValue(behavior.median_answer_sec, "sec")}
            label="thường mất mỗi câu"
          />
        </div>
        {activity.days_since_last_active !== null && activity.days_since_last_active > 0 && (
          <p
            className={`mt-3 text-[12px] ${
              flagged.has("activity.days_since_last_active") ? "text-warn" : "text-muted"
            }`}
          >
            Lần học gần nhất cách đây {activity.days_since_last_active} ngày.
          </p>
        )}
      </div>

      <div>
        <SubHeading>Thói quen làm bài</SubHeading>
        <p className="mt-1 text-[12px] text-muted">
          {behavior.answers > 0
            ? `${behavior.answers} câu trả lời trong ${behavior.window_days} ngày qua`
            : `Chưa có câu trả lời nào trong ${behavior.window_days} ngày qua`}
        </p>
        <div className="mt-4 space-y-3.5">
          {rates.map((r) => (
            <Bar
              key={r.key}
              label={r.label}
              value={formatValue(r.value, "pct")}
              percent={(r.value ?? 0) * 100}
              flagged={flagged.has(r.key)}
            />
          ))}
        </div>
      </div>

      <div>
        <SubHeading>Mức tập trung</SubHeading>
        <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-2.5 text-[12px]">
          {(
            [
              ["behavior.focus_lost_per_session", behavior.focus_lost_per_session, "num"],
              ["behavior.idle_per_session", behavior.idle_per_session, "num"],
              ["behavior.lesson_focus_lost", behavior.lesson_focus_lost, "times"],
              ["behavior.lesson_idle", behavior.lesson_idle, "times"],
            ] as const
          ).map(([key, value, format]) => (
            <div key={key}>
              <dt className="text-muted">{METRICS[key].label}</dt>
              <dd
                className={`mt-0.5 text-[15px] font-medium ${
                  flagged.has(key) ? "text-warn" : "text-ink"
                }`}
              >
                {formatValue(value, format)}
              </dd>
            </div>
          ))}
        </dl>
      </div>

      <div>
        <SubHeading>Buổi học</SubHeading>
        <p className="mt-1 text-[12px] text-muted">Số câu đã làm theo buổi</p>
        <div className="mt-4 grid grid-cols-4 gap-3">
          {DAY_PARTS.map((d) => {
            const count = behavior.time_of_day[d.key] ?? 0;
            return (
              <div key={d.key} className="text-center">
                <div className="flex h-[72px] items-end justify-center rounded-[12px] bg-page px-3 pb-0">
                  <span
                    className="block w-full rounded-t-[6px] bg-brand-bar"
                    style={{ height: `${(count / dayMax) * 100}%` }}
                  />
                </div>
                <p className="mt-2 text-[12px] font-medium text-ink">{count}</p>
                <p className="text-[11px] text-muted">{d.label}</p>
                <p className="text-[10px] text-faint">{d.hours}</p>
              </div>
            );
          })}
        </div>
      </div>

      <div>
        <SubHeading>Video bài học</SubHeading>
        {openedLessons.length === 0 ? (
          <p className="mt-2 text-[12px] text-muted">Chưa mở bài học có video nào.</p>
        ) : (
          <div className="mt-3 space-y-3.5">
            {openedLessons.map((l) => (
              <Bar
                key={l.lesson}
                label={l.title}
                value={`${l.watched_percent}%`}
                percent={l.watched_percent ?? 0}
                flagged={flagged.has(`lessons.${l.lesson}.watched_percent`)}
              />
            ))}
          </div>
        )}
      </div>
    </Panel>
  );
}

/* ---------------- Trang ---------------- */

/** Khóa mở mặc định: ưu tiên khóa đã có nhận xét, rồi khóa đã thử phân tích, rồi khóa đầu tiên. */
function useDefaultCourse(list: CourseOut[]): CourseOut | undefined {
  const analyses = useQueries({
    queries: list.map((c) => ({
      queryKey: ["behavior-analysis", c.id],
      queryFn: () => getBehaviorAnalysis(c.id),
    })),
  });
  if (analyses.some((a) => a.isPending)) {
    return undefined;
  }
  const state = (i: number) => analyses[i].data?.state ?? "none";
  return (
    list.find((_, i) => state(i) === "ready") ??
    list.find((_, i) => state(i) !== "none") ??
    list[0]
  );
}

export function BehaviorPage() {
  const courses = useCourses();
  const [params, setParams] = useSearchParams();
  const list = courses.data ?? [];
  const fallback = useDefaultCourse(list);
  const selected = list.find((c) => String(c.id) === params.get("khoa")) ?? fallback;
  const courseId = selected?.id;
  const profile = useProfile(courseId);
  const analysis = useBehaviorAnalysis(courseId);
  const flagged = new Set(
    analysis.data?.state === "ready"
      ? analysis.data.insights.flatMap((i) => Object.keys(i.evidence))
      : []
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-medium text-ink">Hành vi học tập</h1>
          <p className="mt-1 text-[13px] text-muted">
            Hệ thống ghi lại cách bạn học, AI nhận xét để bạn điều chỉnh.
          </p>
        </div>
        {list.length > 1 && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chọn khóa học">
            {list.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={c.id === courseId}
                onClick={() => setParams({ khoa: String(c.id) }, { replace: true })}
                className={`h-[38px] max-w-[260px] truncate rounded-full px-4 text-[13px] transition ${
                  c.id === courseId
                    ? "bg-ink font-medium text-white"
                    : "bg-white text-ink hover:bg-brand-soft"
                }`}
              >
                {c.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {(courses.isPending || (list.length > 0 && !selected)) && (
        <div className="h-60 animate-pulse rounded-[22px] bg-white" />
      )}
      {!courses.isPending && list.length === 0 && (
        <Panel className="px-6 py-10 text-center text-[14px] text-muted">
          {courses.error ? "Không tải được danh sách khóa học." : "Chưa có khóa học nào."}
        </Panel>
      )}

      {selected && <JourneyBar current="hanh-vi" courseId={courseId} />}

      {selected && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_362px]">
          <div className="min-w-0 space-y-6">
            <AnalysisPanel courseId={courseId} profile={profile.data} />
            {profile.data && <RecentSessions sessions={profile.data.recent_sessions} />}
          </div>
          <div className="min-w-0">
            {profile.isPending && <div className="h-96 animate-pulse rounded-[22px] bg-white" />}
            {profile.error && (
              <Panel className="px-6 py-8 text-center text-[14px] text-muted">
                {extractApiErrorMessage(profile.error, "Không tải được số liệu.")}
              </Panel>
            )}
            {profile.data && <ObservedPanel profile={profile.data} flagged={flagged} />}
          </div>
        </div>
      )}
    </div>
  );
}
