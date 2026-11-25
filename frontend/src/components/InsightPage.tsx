import type { ReactNode } from "react";
import type { useInsightCourse } from "../hooks/useInsightCourse";
import type { CourseOut } from "../api/types";
import { IconRefresh } from "./Icons";

/** Khung chung: tiêu đề, chọn khóa, trạng thái tải. Nội dung chỉ hiện khi đã chọn được khóa. */
export function InsightPageShell({
  title,
  description,
  picker,
  children,
}: {
  title: string;
  description: string;
  picker: ReturnType<typeof useInsightCourse>;
  children: (course: CourseOut) => ReactNode;
}) {
  const { courses, list, selected, select } = picker;
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-medium text-ink">{title}</h1>
          <p className="mt-1 text-[13px] text-muted">{description}</p>
        </div>
        {list.length > 1 && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chọn khóa học">
            {list.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={c.id === selected?.id}
                onClick={() => select(c.id)}
                className={`h-[38px] max-w-[260px] truncate rounded-full px-4 text-[13px] transition ${
                  c.id === selected?.id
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
        <section className="rounded-[22px] bg-white px-6 py-10 text-center text-[14px] text-muted">
          {courses.error ? "Không tải được danh sách khóa học." : "Chưa có khóa học nào."}
        </section>
      )}
      {selected && children(selected)}
    </div>
  );
}

/** Nút chạy lại việc AI, quay khi đang chạy. */
export function RerunButton({
  busy,
  disabled,
  idleLabel,
  busyLabel,
  onClick,
}: {
  busy: boolean;
  disabled?: boolean;
  idleLabel: string;
  busyLabel: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      disabled={disabled || busy}
      className="inline-flex h-[40px] items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/50"
    >
      <IconRefresh size={16} className={busy ? "animate-spin" : ""} />
      {busy ? busyLabel : idleLabel}
    </button>
  );
}
