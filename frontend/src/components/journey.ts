import type { ComponentType } from "react";
import {
  IconBook,
  IconClock,
  IconPractice,
  IconRoute,
  IconTrend,
  type IconProps,
} from "./Icons";

export type JourneyKey = "hoc" | "luyen-tap" | "hanh-vi" | "nang-luc" | "lo-trinh";

export const JOURNEY_STEPS: {
  key: JourneyKey;
  label: string;
  hint: string;
  to: string;
  icon: ComponentType<IconProps>;
}[] = [
  { key: "hoc", label: "Học bài", hint: "Xem video, đọc bài", to: "/thu-vien", icon: IconBook },
  {
    key: "luyen-tap",
    label: "Luyện tập",
    hint: "Làm bài, nộp phiên",
    to: "/luyen-tap",
    icon: IconPractice,
  },
  {
    key: "hanh-vi",
    label: "Hành vi học tập",
    hint: "AI nhận xét cách học",
    to: "/hanh-vi",
    icon: IconClock,
  },
  {
    key: "nang-luc",
    label: "Năng lực",
    hint: "AI đánh giá, dự đoán",
    to: "/nang-luc",
    icon: IconTrend,
  },
  {
    key: "lo-trinh",
    label: "Lộ trình học",
    hint: "Bước tiếp theo cho bạn",
    to: "/lo-trinh",
    icon: IconRoute,
  },
];

/** Gắn khóa đang xem (?khoa=) cho các trang đọc theo khóa. */
export function journeyLink(to: string, courseId?: number): string {
  if (courseId === undefined || to === "/thu-vien") return to;
  return `${to}?khoa=${courseId}`;
}
