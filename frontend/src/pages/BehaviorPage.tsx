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
import { IconCheck, IconClock, IconTrend, Sparkle } from "../components/Icons";
import { LiquidCourseDock, RerunButton } from "../components/InsightPage";
import { JourneyBar } from "../components/LearningJourney";
import { LiquidSegmentedTabs } from "../components/LiquidTabs";

type BehaviorTab = "insights" | "metrics" | "sessions";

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

const SEVERITY: Record<InsightSeverity, { label: string; className: string; dot: string }> = {
  high: { label: "Ưu tiên cao", className: "bg-[#FCF1EB] text-warn", dot: "bg-warn" },
  medium: { label: "Cần chú ý", className: "bg-brand-soft text-brand-ink", dot: "bg-brand" },
  low: { label: "Theo dõi nhẹ", className: "bg-sky-soft text-sky", dot: "bg-sky" },
};

type Format = "pct" | "pct100" | "sec" | "num" | "times" | "days";

const METRICS: Record<string, { label: string; format: Format }> = {
  "behavior.rapid_guess_rate": { label: "Trả lời quá nhanh", format: "pct" },
  "behavior.median_answer_sec": { label: "Thời gian mỗi câu", format: "sec" },
  "behavior.median_answer_sec_standalone": { label: "Thời gian câu đơn", format: "sec" },
  "behavior.median_answer_sec_passage": { label: "Thời gian câu theo đoạn", format: "sec" },
  "behavior.overall_correct_rate": { label: "Tỉ lệ đúng", format: "pct" },
  "behavior.abandon_rate_30d": { label: "Phiên bỏ dở", format: "pct" },
  "behavior.finished_sessions": { label: "Số phiên đã làm", format: "num" },
  "behavior.practice_sessions": { label: "Số phiên luyện tập", format: "num" },
  "behavior.lesson_focus_lost_per_view": { label: "Rời tab mỗi lần xem bài", format: "num" },
  "behavior.lesson_idle_per_view": { label: "Treo máy mỗi lần xem bài", format: "num" },
  "behavior.left_lessons": { label: "Bài rời đi khi chưa xong", format: "num" },
  "behavior.left_lessons_watched_percent": { label: "Mức xem TB bài chưa xong", format: "pct100" },
  "behavior.video_seeks": { label: "Lần tua video", format: "times" },
  "behavior.late_session.first_half_rapid_rate": {
    label: "Trả lời nhanh nửa đầu",
    format: "pct",
  },
  "behavior.late_session.second_half_rapid_rate": {
    label: "Trả lời nhanh nửa cuối",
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
  "activity.max_day_share_7d": { label: "Thời gian dồn 1 ngày", format: "pct" },
  "activity.max_day_minutes_7d": { label: "Phút học ngày nhiều nhất", format: "num" },
  "activity.returned_after_gap_days": { label: "Vừa quay lại sau", format: "days" },
  "goal.days_left": { label: "Số ngày tới kỳ thi", format: "days" },
  "goal.daily_minutes": { label: "Mục tiêu phút mỗi ngày", format: "num" },
};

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
  open: { label: "Đang làm", className: "bg-white/80 text-muted" },
};

const number = new Intl.NumberFormat("vi-VN", { maximumFractionDigits: 1 });

function formatValue(value: number | null | undefined, format: Format): string {
  if (value === null || value === undefined) return "—";
  switch (format) {
    case "pct":
      return `${number.format(value * 100)}%`;
    case "pct100":
      return `${number.format(value)}%`;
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

function describeMetric(key: string, value: number, names: Names): { label: string; value: string } {
  const video = /^lessons\.(.+)\.watched_percent$/.exec(key);
  if (video) {
    return {
      label: `Xem video "${names.lessons.get(video[1]) ?? video[1]}"`,
      value: `${number.format(value)}%`,
    };
  }
  const skill = /^skills\.(.+)\.(correct_rate|rapid_guess_rate)$/.exec(key);
  if (skill) {
    const what = skill[2] === "correct_rate" ? "Đúng" : "Trả lời quá nhanh";
    return {
      label: `${what} · ${names.skills.get(skill[1]) ?? skill[1]}`,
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
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

/* ---------------- Dải KPI tổng quan 4 ô trên đầu trang ---------------- */

function BehaviorKpiStrip({ profile }: { profile: LearnerProfileOut }) {
  const { activity, behavior } = profile;
  const tiles = [
    {
      value: `${activity.active_days_7d}/7`,
      label: "Ngày học tuần này",
      tone: "text-brand-ink",
    },
    {
      value: `${activity.study_minutes_7d} phút`,
      label: "Tổng thời gian học 7 ngày",
      tone: "text-ink",
    },
    {
      value: `${activity.sessions.submitted}/${activity.sessions.total}`,
      label: "Phiên hoàn thành nộp bài",
      tone: "text-ok",
    },
    {
      value: formatValue(behavior.median_answer_sec, "sec"),
      label: "Tốc độ trung bình / câu",
      tone: "text-sky",
    },
  ];
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      {tiles.map((t) => (
        <div key={t.label} className="liquid-glass-card rounded-[20px] px-4 py-3.5">
          <p className={`text-[22px] font-semibold tracking-[-0.015em] ${t.tone}`}>{t.value}</p>
          <p className="mt-1 text-[12px] text-muted">{t.label}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Thẻ Nhận định hành vi (tách khối rõ ràng) ---------------- */

function Feedback({ insight, courseId }: { insight: InsightOut; courseId: number | undefined }) {
  const feedback = useInsightFeedback(courseId);
  const [asking, setAsking] = useState(false);
  const send = (data: Parameters<typeof feedback.mutate>[0]["data"]) => {
    feedback.mutate({ id: insight.id, data }, { onSuccess: () => setAsking(false) });
  };
  const btn =
    "h-[30px] rounded-full px-3 text-[12px] font-medium transition disabled:cursor-not-allowed disabled:opacity-50";

  if (insight.user_feedback && !asking) {
    const reason = REASONS.find((r) => r.code === insight.feedback_reason_code);
    return (
      <div className="mt-3.5 flex flex-wrap items-center justify-between gap-2 border-t border-line/70 pt-3 text-[12px] text-muted">
        <span className="inline-flex items-center gap-1.5">
          <IconCheck size={13} className="text-ok" />
          {insight.user_feedback === "agree"
            ? "Bạn đã xác nhận nhận định này phù hợp."
            : `Bạn phản hồi chưa đúng${reason ? ` (${reason.label.toLowerCase()})` : ""}.`}
        </span>
        <button
          type="button"
          onClick={() => setAsking(true)}
          className="font-medium text-brand-ink hover:underline"
        >
          Đổi ý
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3.5 border-t border-line/70 pt-3">
      {asking ? (
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="mr-1 text-[12px] text-muted">Vì sao chưa đúng?</span>
          {REASONS.map((r) => (
            <button
              key={r.code}
              type="button"
              disabled={feedback.isPending}
              onClick={() => send({ feedback: "disagree", reason_code: r.code })}
              className={`${btn} liquid-glass-pill text-ink hover:text-brand-ink`}
            >
              {r.label}
            </button>
          ))}
          <button
            type="button"
            onClick={() => setAsking(false)}
            className={`${btn} text-muted hover:text-ink`}
          >
            Hủy
          </button>
        </div>
      ) : (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12px] text-muted">Nhận định này có đúng với bạn không?</span>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={feedback.isPending}
              onClick={() => send({ feedback: "agree" })}
              className={`${btn} bg-[#E8F4EF] text-ok hover:brightness-95`}
            >
              Đúng với mình
            </button>
            <button
              type="button"
              disabled={feedback.isPending}
              onClick={() => setAsking(true)}
              className={`${btn} liquid-glass-pill text-ink hover:text-brand-ink`}
            >
              Chưa đúng
            </button>
          </div>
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
    <article className="liquid-glass-surface rounded-[20px] p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className={`h-2.5 w-2.5 rounded-full ${severity.dot}`} />
          <h3 className="text-[16px] font-semibold text-ink">
            {KIND_LABEL[insight.kind] ?? KIND_LABEL.other}
          </h3>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${severity.className}`}>
            {severity.label}
          </span>
        </div>

        <ul className="flex flex-wrap gap-1.5" aria-label="Số liệu dẫn chứng">
          {Object.entries(insight.evidence).map(([key, value]) => {
            const m = describeMetric(key, value, names);
            return (
              <li
                key={key}
                className="rounded-full border border-white/90 bg-white/80 px-2.5 py-0.5 text-[11.5px] text-muted"
              >
                {m.label}: <strong className="text-ink">{m.value}</strong>
              </li>
            );
          })}
        </ul>
      </div>

      <p className="mt-3 text-[14px] leading-relaxed text-ink">{insight.summary}</p>

      {(insight.cause || insight.impact) && (
        <div className="mt-3.5 grid gap-2.5 md:grid-cols-2">
          {insight.cause && (
            <div className="rounded-[14px] border border-white/85 bg-white/75 px-3.5 py-2.5 text-[12.5px] leading-relaxed">
              <p className="eyebrow text-[10px] text-muted">Nguyên nhân có thể</p>
              <p className="mt-1 text-ink-2">{insight.cause}</p>
            </div>
          )}
          {insight.impact && (
            <div className="rounded-[14px] border border-warn/15 bg-[#FCF1EB]/65 px-3.5 py-2.5 text-[12.5px] leading-relaxed">
              <p className="eyebrow text-[10px] text-warn">Ảnh hưởng tới kết quả</p>
              <p className="mt-1 text-ink-2">{insight.impact}</p>
            </div>
          )}
        </div>
      )}

      {insight.suggestion && (
        <div className="mt-3 flex items-start gap-2.5 rounded-[14px] border border-brand/20 bg-brand-soft/75 px-4 py-3 text-[13px] leading-relaxed text-ink">
          <Sparkle size={15} className="mt-0.5 shrink-0 text-brand-ink" />
          <p>
            <strong className="text-brand-ink">Hành động gợi ý: </strong>
            {insight.suggestion}
          </p>
        </div>
      )}

      <Feedback insight={insight} courseId={courseId} />
    </article>
  );
}

const REFRESH_NOTE: Record<string, string> = {
  up_to_date: "Chưa có dữ liệu mới kể từ lần phân tích trước, kết quả vẫn như cũ.",
  insufficient_data: "Chưa đủ câu trả lời để phân tích.",
  already_pending: "Đang có một lần phân tích chờ chạy.",
};

function InsightsTabView({
  courseId,
  analysis,
  isPending,
  error,
  profile,
}: {
  courseId: number | undefined;
  analysis: BehaviorAnalysisOut | undefined;
  isPending: boolean;
  error: unknown;
  profile: LearnerProfileOut | undefined;
}) {
  const refresh = useRefreshBehavior(courseId);
  const [showAside, setShowAside] = useState(false);

  const names: Names = {
    lessons: new Map((profile?.lessons ?? []).map((l) => [l.lesson, l.title])),
    skills: new Map((profile?.skills ?? []).map((x) => [x.skill, x.name])),
  };
  const note = refresh.data && !refresh.data.queued ? REFRESH_NOTE[refresh.data.reason] : null;
  const busy = Boolean(analysis?.pending) || refresh.isPending;

  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line/75 pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[19px] font-semibold text-ink">Nhận định AI về thói quen học</h2>
            {analysis?.model && (
              <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-ink">
                AI {analysis.model}
              </span>
            )}
          </div>
          <p className="mt-1 text-[12px] text-muted">
            {analysis?.generated_at
              ? `Cập nhật ${formatTime(analysis.generated_at)} · Dựa trên ${analysis.answers_count} câu trả lời gần nhất`
              : "AI đọc số liệu tốc độ, mức tập trung và nhịp làm bài để gợi ý điều chỉnh."}
          </p>
        </div>
        <RerunButton
          busy={busy}
          disabled={courseId === undefined}
          idleLabel={analysis?.state === "none" ? "Phân tích ngay" : "Phân tích lại"}
          busyLabel="Đang phân tích…"
          onClick={() => refresh.mutate()}
        />
      </div>

      {note && <p className="mt-3 text-[13px] text-muted">{note}</p>}
      {refresh.error && (
        <p className="mt-3 text-[13px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu phân tích.")}
        </p>
      )}
      {analysis?.last_failed && !analysis.pending && (
        <p className="mt-3 text-[13px] text-warn">
          Lần phân tích gần nhất không thành công, đang hiển thị kết quả trước đó.
        </p>
      )}

      <div className="mt-5 space-y-4">
        {isPending && courseId !== undefined && (
          <div className="h-44 animate-pulse rounded-[20px] bg-white/70" />
        )}
        {Boolean(error) && (
          <p className="py-8 text-center text-[14px] text-muted">
            {extractApiErrorMessage(error, "Không tải được nhận xét.")}
          </p>
        )}

        {analysis?.inactivity_alert && (
          <div className="rounded-[18px] border border-warn/25 bg-[#FCF1EB]/85 px-5 py-4">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-[15px] font-semibold text-ink">{KIND_LABEL.inactive}</h3>
              <span className="rounded-full bg-white px-2.5 py-0.5 text-[10.5px] font-semibold text-warn">
                Cảnh báo nghỉ lâu
              </span>
            </div>
            <p className="mt-1.5 text-[13.5px] text-ink-2">{analysis.inactivity_alert.message}</p>
            <p className="mt-1 text-[13px] text-ink">
              <strong className="text-brand-ink">Gợi ý: </strong>
              {analysis.inactivity_alert.suggestion}
            </p>
          </div>
        )}

        {analysis?.state === "none" && (
          <p className="py-8 text-center text-[14px] text-muted">
            {analysis.pending
              ? "Đang phân tích lần đầu, trang sẽ tự cập nhật khi xong."
              : "Chưa có nhận xét. Hệ thống tự phân tích sau mỗi phiên làm bài, hoặc bạn bấm Phân tích ngay."}
          </p>
        )}

        {analysis?.state === "insufficient_data" && (
          <p className="py-8 text-center text-[14px] text-muted">
            Cần ít nhất {analysis.min_answers} câu trả lời trong 30 ngày để phân tích (hiện có{" "}
            {analysis.answers_count} câu).
          </p>
        )}

        {analysis?.state === "ready" && (
          <>
            {analysis.summary && (
              <div className="liquid-glass-banner rounded-[18px] px-4 py-3.5">
                <p className="text-[14.5px] font-medium leading-relaxed text-ink">
                  {analysis.summary}
                </p>
                {analysis.changes.length > 0 && (
                  <div className="mt-3 flex flex-wrap gap-2">
                    {analysis.changes.map((c) => (
                      <span
                        key={c.metric}
                        className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-[12px] font-medium ${
                          c.direction === "improved"
                            ? "bg-[#E8F4EF] text-ok"
                            : c.direction === "worsened"
                              ? "bg-[#FCF1EB] text-warn"
                              : "bg-white/85 text-ink-2"
                        }`}
                      >
                        <IconTrend size={13} />
                        {c.text}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {analysis.insights.length === 0 ? (
              <p className="liquid-glass-surface rounded-[16px] px-4 py-5 text-center text-[13.5px] text-muted">
                Không thấy thói quen nào đáng lo ngại — bạn đang giữ nhịp học rất tốt.
              </p>
            ) : (
              <div className="space-y-3.5">
                {analysis.insights.map((insight) => (
                  <InsightCard
                    key={insight.id}
                    insight={insight}
                    names={names}
                    courseId={courseId}
                  />
                ))}
              </div>
            )}

            {(analysis.dismissed_signals.length > 0 || analysis.deferred.length > 0) && (
              <div className="rounded-[16px] border border-dashed border-brand/25 bg-white/50 px-4 py-3">
                <button
                  type="button"
                  onClick={() => setShowAside((v) => !v)}
                  className="flex w-full items-center justify-between text-left text-[12.5px] font-semibold text-ink-2 hover:text-brand-ink"
                >
                  <span>
                    Ghi chú kiểm chứng của AI ({analysis.dismissed_signals.length} tín hiệu đã loại trừ
                    {analysis.deferred.length > 0 ? ` · ${analysis.deferred.length} để lần sau` : ""})
                  </span>
                  <span className="text-brand-ink">{showAside ? "Thu gọn" : "Xem chi tiết"}</span>
                </button>
                {showAside && (
                  <div className="mt-2.5 space-y-2 border-t border-line/70 pt-2.5 text-[12.5px] text-ink-2">
                    {analysis.dismissed_signals.map((d) => (
                      <p key={d.kind}>
                        <strong className="text-ink">{KIND_LABEL[d.kind] ?? d.kind}:</strong>{" "}
                        {d.reason}
                      </p>
                    ))}
                    {analysis.deferred.length > 0 && (
                      <p className="text-muted">
                        Tạm để lần sau: {analysis.deferred.map((k) => KIND_LABEL[k] ?? k).join(", ")}.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </>
        )}
      </div>
    </Panel>
  );
}

/* ---------------- Tab 2: Số liệu ghi nhận & Thói quen ---------------- */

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
      <div className="flex justify-between gap-3 text-[12.5px]">
        <span className="truncate font-medium text-ink">{label}</span>
        <span className={flagged ? "font-semibold text-warn" : "font-medium text-muted"}>
          {value}
        </span>
      </div>
      <span className="mt-1.5 block h-[6px] overflow-hidden rounded-full bg-track">
        <span
          className={`block h-full rounded-full transition-all duration-300 ${
            flagged ? "bg-warn" : "bg-brand"
          }`}
          style={{ width: `${Math.max(0, Math.min(100, percent))}%` }}
        />
      </span>
    </div>
  );
}

function MetricsTabView({
  profile,
  flagged,
}: {
  profile: LearnerProfileOut;
  flagged: Set<string>;
}) {
  const { activity, behavior } = profile;
  const rates: { key: string; label: string; value: number | null }[] = [
    { key: "behavior.rapid_guess_rate", label: "Trả lời quá nhanh (< 3 giây)", value: behavior.rapid_guess_rate },
    { key: "behavior.answer_change_rate", label: "Đổi đáp án trước khi nộp", value: behavior.answer_change_rate },
    { key: "behavior.hint_rate", label: "Mở gợi ý khi làm bài", value: behavior.hint_rate },
    { key: "behavior.skip_rate", label: "Bỏ qua câu hỏi", value: behavior.skip_rate },
    { key: "activity.sessions.abandon_rate", label: "Tỉ lệ phiên bỏ dở", value: activity.sessions.abandon_rate },
  ];
  const dayMax = Math.max(1, ...DAY_PARTS.map((d) => behavior.time_of_day[d.key] ?? 0));
  const openedLessons = profile.lessons.filter((l) => l.watched_percent !== null);

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <Panel className="space-y-6 p-5 sm:p-6">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Thói quen làm bài</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            {behavior.answers > 0
              ? `Tổng hợp từ ${behavior.answers} câu trả lời trong ${behavior.window_days} ngày qua (chỉ số cam được AI lưu ý)`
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

        <div className="border-t border-line/75 pt-5">
          <h3 className="text-[15px] font-semibold text-ink">Mức độ tập trung</h3>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-[12px]">
            {(
              [
                ["behavior.focus_lost_per_session", behavior.focus_lost_per_session, "num"],
                ["behavior.idle_per_session", behavior.idle_per_session, "num"],
                ["behavior.lesson_focus_lost", behavior.lesson_focus_lost, "times"],
                ["behavior.lesson_idle", behavior.lesson_idle, "times"],
              ] as const
            ).map(([key, value, format]) => (
              <div key={key} className="liquid-glass-surface rounded-[14px] px-3.5 py-2.5">
                <dt className="text-muted">{METRICS[key].label}</dt>
                <dd
                  className={`mt-1 text-[17px] font-semibold ${
                    flagged.has(key) ? "text-warn" : "text-ink"
                  }`}
                >
                  {formatValue(value, format)}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Panel>

      <Panel className="space-y-6 p-5 sm:p-6">
        <div>
          <h2 className="text-[17px] font-semibold text-ink">Nhịp học theo khung giờ</h2>
          <p className="mt-0.5 text-[12px] text-muted">Số câu đã làm theo buổi trong 30 ngày</p>
          <div className="mt-4 grid grid-cols-4 gap-3">
            {DAY_PARTS.map((d) => {
              const count = behavior.time_of_day[d.key] ?? 0;
              const isPeak = count === dayMax && count > 0;
              return (
                <div key={d.key} className="text-center">
                  <div className="liquid-glass-surface flex h-[96px] items-end justify-center rounded-[14px] px-3 pb-0 pt-3">
                    <span
                      className={`block w-full rounded-t-[8px] transition-all ${
                        isPeak ? "bg-brand" : "bg-brand-bar"
                      }`}
                      style={{ height: `${Math.max(count > 0 ? 12 : 0, (count / dayMax) * 100)}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[13px] font-semibold text-ink">{count}</p>
                  <p className="text-[11.5px] font-medium text-muted">{d.label}</p>
                  <p className="text-[10px] text-faint">{d.hours}</p>
                </div>
              );
            })}
          </div>
        </div>

        <div className="border-t border-line/75 pt-5">
          <h3 className="text-[15px] font-semibold text-ink">Tiến độ xem video bài giảng</h3>
          {openedLessons.length === 0 ? (
            <p className="mt-2 text-[12.5px] text-muted">
              Khóa học này chủ yếu là bài giảng tương tác hoặc bạn chưa mở video nào.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {openedLessons.slice(0, 5).map((l) => (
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
    </div>
  );
}

/* ---------------- Tab 3: Lịch sử phiên làm bài ---------------- */

function SessionsTabView({ sessions }: { sessions: ProfileSession[] }) {
  return (
    <Panel className="p-5 sm:p-6">
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-[18px] font-semibold text-ink">Phiên làm bài gần đây</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Theo dõi trạng thái hoàn thành và độ chính xác qua từng phiên.
          </p>
        </div>
        <span className="rounded-full bg-brand-soft px-3 py-1 text-[12px] font-semibold text-brand-ink">
          {sessions.length} phiên
        </span>
      </div>

      {sessions.length === 0 ? (
        <p className="mt-6 py-6 text-center text-[13.5px] text-muted">
          Chưa có phiên làm bài nào trong khóa này.
        </p>
      ) : (
        <div className="mt-4 space-y-2">
          {sessions.map((s, i) => {
            const end = END_LABEL[s.end] ?? END_LABEL.open;
            const acc = s.total > 0 ? Math.round((s.correct / s.total) * 100) : 0;
            return (
              <div
                key={`${s.date}-${i}`}
                className="liquid-glass-surface flex flex-wrap items-center justify-between gap-3 rounded-[16px] px-4 py-3 text-[13px]"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <span className="rounded-[10px] bg-white/90 px-2.5 py-1 text-[12px] font-semibold text-ink-2">
                    {formatDay(s.date)}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-ink">
                      {MODE_LABEL[s.mode] ?? s.mode}
                    </p>
                    <p className="text-[11.5px] text-muted">
                      Đã làm {s.answered}/{s.total} câu · {number.format(s.active_min)} phút tập trung
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-3">
                  <span className="text-[13px] font-semibold text-ink">
                    {s.correct}/{s.total} đúng{" "}
                    <span className="text-[12px] font-medium text-brand-ink">({acc}%)</span>
                  </span>
                  <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${end.className}`}>
                    {end.label}
                  </span>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </Panel>
  );
}

/* ---------------- Trang Hành vi học tập ---------------- */

function useDefaultCourse(list: CourseOut[]): CourseOut | undefined {
  const analyses = useQueries({
    queries: list.map((c) => ({
      queryKey: ["behavior-analysis", c.id],
      queryFn: () => getBehaviorAnalysis(c.id),
    })),
  });
  if (analyses.some((a) => a.isPending)) return undefined;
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
  const [tab, setTab] = useState<BehaviorTab>("insights");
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
      <div className="space-y-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">
            Hành vi học tập
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            Hệ thống theo dõi thói quen làm bài và mức tập trung, AI phân tích gọn để bạn điều chỉnh kịp thời.
          </p>
        </div>
        {list.length > 1 && (
          <LiquidCourseDock
            courses={list}
            selectedId={courseId}
            onSelect={(id) => setParams({ khoa: String(id) }, { replace: true })}
          />
        )}
      </div>

      {(courses.isPending || (list.length > 0 && !selected)) && (
        <div className="h-60 animate-pulse rounded-[24px] bg-white/80" />
      )}
      {!courses.isPending && list.length === 0 && (
        <Panel className="px-6 py-10 text-center text-[14px] text-muted">
          {courses.error ? "Không tải được danh sách khóa học." : "Chưa có khóa học nào."}
        </Panel>
      )}

      {selected && <JourneyBar current="hanh-vi" courseId={courseId} />}

      {selected && (
        <div className="space-y-5">
          {profile.data && <BehaviorKpiStrip profile={profile.data} />}

          <LiquidSegmentedTabs
            ariaLabel="Chế độ xem hành vi"
            value={tab}
            onChange={setTab}
            items={[
              {
                value: "insights",
                label: "Nhận định & Gợi ý AI",
                badge: analysis.data?.insights.length ?? 0,
                icon: <Sparkle size={13} />,
              },
              {
                value: "metrics",
                label: "Chỉ số & Thói quen",
                icon: <IconTrend size={14} />,
              },
              {
                value: "sessions",
                label: "Phiên gần đây",
                badge: profile.data?.recent_sessions.length ?? 0,
                icon: <IconClock size={14} />,
              },
            ]}
          />

          {tab === "insights" && (
            <InsightsTabView
              courseId={courseId}
              analysis={analysis.data}
              isPending={analysis.isPending}
              error={analysis.error}
              profile={profile.data}
            />
          )}

          {tab === "metrics" &&
            (profile.isPending ? (
              <div className="h-72 animate-pulse rounded-[24px] bg-white/80" />
            ) : profile.data ? (
              <MetricsTabView profile={profile.data} flagged={flagged} />
            ) : (
              <Panel className="px-6 py-8 text-center text-[14px] text-muted">
                {extractApiErrorMessage(profile.error, "Không tải được số liệu.")}
              </Panel>
            ))}

          {tab === "sessions" &&
            (profile.isPending ? (
              <div className="h-60 animate-pulse rounded-[24px] bg-white/80" />
            ) : (
              <SessionsTabView sessions={profile.data?.recent_sessions ?? []} />
            ))}
        </div>
      )}
    </div>
  );
}
