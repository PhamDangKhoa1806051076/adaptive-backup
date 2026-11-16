import type { LessonStatus } from "../../api/types";

const LESSON_STATUS_CONFIG: Record<
  LessonStatus,
  { label: string; badgeClass: string }
> = {
  not_started: {
    label: "Chưa học",
    badgeClass: "bg-slate-100 text-slate-700",
  },
  in_progress: {
    label: "Đang học",
    badgeClass: "bg-amber-50 text-amber-700",
  },
  completed: {
    label: "Đã xong",
    badgeClass: "bg-emerald-50 text-emerald-700",
  },
};

export function LessonStatusBadge({ status }: { status: LessonStatus }) {
  const config = LESSON_STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${config.badgeClass}`}
    >
      {config.label}
    </span>
  );
}
