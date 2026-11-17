import type { PlanOut } from "../api/types";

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
