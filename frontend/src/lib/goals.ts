import type { AnalyticsSummaryOut, PlanOut } from "../api/types";

export const TARGET_PRESETS = [60, 70, 80, 85];
export const MINUTE_PRESETS = [15, 20, 30, 45, 60];

/** Nhãn ngắn cho tình trạng kế hoạch. */
export function planLabel(plan: PlanOut): { text: string; tone: "ok" | "warn" | "muted" } {
  switch (plan.status) {
    case "done":
      return { text: "Đã đạt mục tiêu", tone: "ok" };
    case "on_track":
      return { text: "Kịp mục tiêu", tone: "ok" };
    case "behind": {
      const gap =
        plan.minutes_needed_per_day !== null && plan.daily_minutes !== null
          ? plan.minutes_needed_per_day - plan.daily_minutes
          : null;
      return {
        text: gap !== null && gap > 0 ? `Thiếu ${gap} phút/ngày` : "Chưa kịp",
        tone: "warn",
      };
    }
    case "no_date":
      return { text: "Chưa có ngày thi", tone: "muted" };
    case "unreachable":
      return { text: "Mục tiêu quá cao", tone: "warn" };
    default:
      return { text: "Chưa đặt mục tiêu", tone: "muted" };
  }
}

export function fmt1(n: number): string {
  return n.toLocaleString("vi-VN", { maximumFractionDigits: 1 });
}

/** Điều hệ thống nhận thấy từ cách học, kèm việc nó đã điều chỉnh. */
export function behaviorNotes(s: AnalyticsSummaryOut): string[] {
  const f = s.flags;
  const out: string[] = [];
  const rush = f.rushing_skills;
  if (rush.length > 0) {
    const names = rush
      .slice(0, 2)
      .map((r) => r.skill_name)
      .join(", ");
    const more = rush.length > 2 ? ` và ${rush.length - 2} bài khác` : "";
    out.push(
      `Trả lời quá nhanh ở ${names}${more}. Những lượt đó không tính vào năng lực; nên đọc lại lý thuyết trước khi luyện.`
    );
  }
  if (f.review_first)
    out.push(
      `${f.overdue_reviews} bài quá hạn ôn. Tạm dừng bài mới, đưa ôn tập lên trước.`
    );
  else if (f.overdue_reviews > 0)
    out.push(`${f.overdue_reviews} bài quá hạn ôn. Ôn trước để không quên.`);
  if (f.cramming)
    out.push("Học dồn vào ít ngày. Nên chia đều mỗi ngày một ít.");
  if (f.short_sessions)
    out.push("Hay bỏ dở phiên. Phiên luyện thông minh được rút ngắn.");
  return out;
}
