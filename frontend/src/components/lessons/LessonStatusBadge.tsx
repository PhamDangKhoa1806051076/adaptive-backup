import { CheckCircle2, Circle, PlayCircle } from "lucide-react";
import type { LessonStatus } from "../../api/types";

const LESSON_STATUS_CONFIG: Record<
  LessonStatus,
  {
    label: string;
    badgeClass: string;
    Icon: typeof CheckCircle2;
  }
> = {
  not_started: {
    label: "Chưa học",
    badgeClass:
      "bg-slate-100 text-slate-600 ring-1 ring-inset ring-slate-200/80",
    Icon: Circle,
  },
  in_progress: {
    label: "Đang học",
    badgeClass:
      "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-500/20",
    Icon: PlayCircle,
  },
  completed: {
    label: "Đã xong",
    badgeClass:
      "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-500/20",
    Icon: CheckCircle2,
  },
};

export function LessonStatusBadge({ status }: { status: LessonStatus }) {
  const { label, badgeClass, Icon } = LESSON_STATUS_CONFIG[status];
  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-semibold ${badgeClass}`}
    >
      <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>{label}</span>
    </span>
  );
}
