import { useEffect, useState, type ComponentType, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { useBehaviorAnalysis, useMastery } from "../api/insights";
import { useTrackMatrix } from "../api/track";
import {
  IconArrowRight,
  IconCheck,
  IconClock,
  IconCompass,
  IconRefresh,
  IconRoute,
  IconTrend,
  type IconProps,
} from "./Icons";
import { journeyLink } from "./journey";
import { RING_LABEL, percent } from "./trackMeta";

type Status =
  | "loading"
  | "pending"
  | "fresh"
  | "ready"
  | "open"
  | "waiting"
  | "failed"
  | "skipped";

const STATUS_BADGE: Record<Status, { label: string; className: string }> = {
  loading: { label: "Đang kiểm tra", className: "bg-page text-muted" },
  pending: { label: "AI đang phân tích", className: "bg-brand-soft text-brand-ink" },
  fresh: { label: "Đã cập nhật", className: "bg-[#E8F4EF] text-ok" },
  ready: { label: "Đã có kết quả", className: "bg-[#E8F4EF] text-ok" },
  open: { label: "Sẵn sàng gợi ý", className: "bg-brand-soft text-brand-ink" },
  waiting: { label: "Chưa đủ dữ liệu", className: "bg-[#FCF1EB] text-warn" },
  failed: { label: "Chưa thành công", className: "bg-[#FCF1EB] text-warn" },
  skipped: { label: "Không áp dụng", className: "bg-page text-muted" },
};

/** Kết quả được tạo sau khi phiên đóng (chừa vài giây lệch đồng hồ giữa máy và server). */
function isAfter(generatedAt: string | null | undefined, since: number): boolean {
  return Boolean(generatedAt) && new Date(generatedAt as string).getTime() >= since - 5000;
}

function Row({
  icon: Icon,
  title,
  status,
  text,
  to,
  action,
}: {
  icon: ComponentType<IconProps>;
  title: string;
  status: Status;
  text: ReactNode;
  to: string;
  action: string;
}) {
  const badge = STATUS_BADGE[status];
  return (
    <li className="flex flex-wrap items-center gap-4 py-4">
      <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-[14px] bg-brand-soft text-brand-ink">
        {status === "pending" ? (
          <IconRefresh size={20} className="animate-spin" />
        ) : status === "fresh" ? (
          <IconCheck size={20} />
        ) : (
          <Icon size={20} />
        )}
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-center gap-2">
          <p className="text-[15px] font-medium text-ink">{title}</p>
          <span className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${badge.className}`}>
            {badge.label}
          </span>
        </div>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">{text}</p>
      </div>
      <Link
        to={to}
        className="inline-flex h-[38px] shrink-0 items-center gap-2 rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page"
      >
        {action} <IconArrowRight size={14} />
      </Link>
    </li>
  );
}

/**
 * Sau khi đóng phiên: AI phân tích hành vi (mọi phiên) và đánh giá năng lực (phiên nộp bài)
 * chạy nền trên server. Khung này hỏi lại trạng thái để người học thấy AI đang làm gì và đi tiếp.
 */
export function AiAfterSession({
  courseId,
  submitted,
  finishedAt,
}: {
  courseId: number;
  submitted: boolean;
  finishedAt: string | null;
}) {
  const [mountedAt] = useState(() => Date.now());
  // Vừa nộp bài từ giữa trang làm bài: đưa về đầu trang tổng kết
  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, []);
  const since = finishedAt ? new Date(finishedAt).getTime() : mountedAt;
  const behavior = useBehaviorAnalysis(courseId);
  const mastery = useMastery(courseId);
  const track = useTrackMatrix();
  const trackNode =
    track.data?.has_selected_track
      ? track.data.nodes.find((n) => n.course_id === courseId) ?? null
      : null;

  const b = behavior.data;
  let behaviorStatus: Status = "loading";
  let behaviorText: ReactNode = "Đang lấy trạng thái phân tích…";
  if (b) {
    if (b.pending) {
      behaviorStatus = "pending";
      behaviorText = "AI đang đọc lại cách bạn làm bài (tốc độ, đoán mò, bỏ dở…). Có thể mất vài phút.";
    } else if (b.state === "insufficient_data") {
      behaviorStatus = "waiting";
      behaviorText = `AI cần ít nhất ${b.min_answers} câu trả lời trong 30 ngày để nhận xét (hiện có ${b.answers_count}).`;
    } else if (b.last_failed) {
      behaviorStatus = "failed";
      behaviorText = "Lần phân tích gần nhất không thành công. Bạn có thể bấm Phân tích lại ở trang Hành vi.";
    } else if (isAfter(b.generated_at, since)) {
      behaviorStatus = "fresh";
      behaviorText = b.summary ?? "AI đã cập nhật nhận xét theo phiên vừa làm.";
    } else if (b.state === "ready") {
      behaviorStatus = "ready";
      behaviorText = b.summary ?? "Đã có nhận xét về cách học của bạn.";
    } else {
      behaviorStatus = "waiting";
      behaviorText = "Chưa có nhận xét. Hệ thống sẽ phân tích sau các phiên tiếp theo.";
    }
  } else if (behavior.error) {
    behaviorStatus = "failed";
    behaviorText = "Không lấy được trạng thái phân tích hành vi.";
  }

  const m = mastery.data;
  let masteryStatus: Status = "loading";
  let masteryText: ReactNode = "Đang lấy trạng thái đánh giá…";
  if (!submitted) {
    masteryStatus = "skipped";
    masteryText = "Chỉ phiên nộp bài mới được dùng để đánh giá năng lực và dự đoán.";
  } else if (m) {
    const prediction = m.state === "ready" ? m.prediction : null;
    if (m.pending) {
      masteryStatus = "pending";
      masteryText = "AI đang đánh giá từng kỹ năng và dự đoán % câu đúng cho phiên tới.";
    } else if (m.state === "insufficient_data") {
      masteryStatus = "waiting";
      masteryText = "Cần làm ít nhất 5 câu ở một kỹ năng để AI đánh giá năng lực.";
    } else if (m.last_failed) {
      masteryStatus = "failed";
      masteryText = "Lần đánh giá gần nhất không thành công. Bạn có thể bấm Đánh giá lại ở trang Năng lực.";
    } else if (m.state === "ready") {
      masteryStatus = isAfter(m.generated_at, since) ? "fresh" : "ready";
      masteryText =
        prediction && prediction.actual_percent === null
          ? `Dự đoán phiên tới: ${prediction.low}–${prediction.high}% câu đúng.`
          : `Đã đánh giá ${m.skills.length} kỹ năng.`;
    } else {
      masteryStatus = "waiting";
      masteryText = "Chưa có đánh giá năng lực.";
    }
  } else if (mastery.error) {
    masteryStatus = "failed";
    masteryText = "Không lấy được trạng thái đánh giá năng lực.";
  }

  const working = behaviorStatus === "pending" || masteryStatus === "pending";
  const loading = behaviorStatus === "loading" || masteryStatus === "loading";

  return (
    <section className="liquid-glass-card rounded-[24px] px-6 py-6 sm:px-7" aria-live="polite">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-[11px] text-brand-ink">Bước tiếp theo</p>
          <h2 className="mt-1.5 text-[20px] font-medium text-ink">
            {working
              ? "AI đang phân tích nền, có thể mất vài phút"
              : loading
                ? "Đang kiểm tra kết quả AI…"
                : "Kết quả AI từ phiên này"}
          </h2>
          <p className="mt-1 text-[13px] text-muted">
            {working
              ? "Bạn có thể xem lại bài hoặc học tiếp; kết quả sẽ tự hiện khi xong."
              : "Xem AI nhận xét cách học, đánh giá năng lực và gợi ý lộ trình."}
          </p>
        </div>
        {working && (
          <span className="inline-flex h-[30px] items-center gap-2 rounded-full bg-brand-soft px-3 text-[12px] text-brand-ink">
            <span className="h-2 w-2 animate-pulse rounded-full bg-brand" /> Đang chạy
          </span>
        )}
      </div>
      <ul className="mt-2 divide-y divide-line">
        <Row
          icon={IconClock}
          title="Phân tích hành vi học tập"
          status={behaviorStatus}
          text={behaviorText}
          to={journeyLink("/hanh-vi", courseId)}
          action="Xem hành vi"
        />
        <Row
          icon={IconTrend}
          title="Năng lực và dự đoán"
          status={masteryStatus}
          text={masteryText}
          to={journeyLink("/nang-luc", courseId)}
          action="Xem năng lực"
        />
        <Row
          icon={IconRoute}
          title="Lộ trình học cá nhân"
          status={masteryStatus === "fresh" || masteryStatus === "ready" ? "open" : "waiting"}
          text="Lộ trình được gợi ý dựa trên năng lực và hành vi học của bạn."
          to={journeyLink("/lo-trinh", courseId)}
          action="Xem lộ trình"
        />
        {trackNode && track.data && (
          <Row
            icon={IconCompass}
            title={`Định hướng · ${track.data.track.title}`}
            status={trackNode.ring === "completed" ? "fresh" : "open"}
            text={
              trackNode.ring === "completed"
                ? trackNode.unlocks.length > 0
                  ? `Bạn đã vững ${trackNode.subject_code} (${percent(trackNode.mastery_ratio)}) — mở khóa ${trackNode.unlocks.map((u) => u.subject_code).join(", ")} trên Bản đồ định hướng.`
                  : `Bạn đã vững ${trackNode.subject_code} (${percent(trackNode.mastery_ratio)}) trong lộ trình ${track.data.track.title}.`
                : `${trackNode.subject_code} đang ở ${RING_LABEL[trackNode.ring]} (${percent(trackNode.mastery_ratio)} nắm vững).`
            }
            to="/dinh-huong"
            action="Xem bản đồ"
          />
        )}
      </ul>
    </section>
  );
}
