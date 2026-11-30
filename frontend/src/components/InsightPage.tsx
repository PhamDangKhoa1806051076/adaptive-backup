import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import type { CourseOut } from "../api/types";
import type { useInsightCourse } from "../hooks/useInsightCourse";
import { IconRefresh } from "./Icons";

/** Rút gọn tên khóa cho vừa viên thuốc chọn khóa (giữ tên đầy đủ ở tooltip). */
function shortCourseLabel(course: CourseOut): string {
  const base = course.title.split(":")[0].trim();
  if (base.length <= 26) return base;
  return `${base.slice(0, 25)}…`;
}

/** Thanh chọn khóa học dạng viên thuốc Liquid Glass trượt mượt. */
export function LiquidCourseDock({
  courses,
  selectedId,
  onSelect,
}: {
  courses: CourseOut[];
  selectedId: number | undefined;
  onSelect: (id: number) => void;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<number, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measure = useCallback(() => {
    const el = selectedId !== undefined ? btnRefs.current[selectedId] : null;
    if (!el) {
      setThumb(null);
      return;
    }
    setThumb({
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    });
  }, [selectedId]);

  useLayoutEffect(() => {
    measure();
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(dock);
    return () => ro.disconnect();
  }, [measure, courses]);

  return (
    <div className="relative inline-flex max-w-full">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1 rounded-[28px] bg-gradient-to-r from-[#dfd6ff]/55 via-white/30 to-[#d5effc]/55 blur-md"
      />
      <div
        ref={dockRef}
        role="tablist"
        aria-label="Chọn khóa học"
        className="liquid-glass-dock relative flex flex-wrap items-center gap-1 rounded-[24px] p-1.5"
      >
        {thumb && (
          <span
            aria-hidden="true"
            className="liquid-glass-thumb pointer-events-none absolute left-0 top-0 rounded-full"
            style={{
              width: `${thumb.width}px`,
              height: `${thumb.height}px`,
              transform: `translate3d(${thumb.left}px, ${thumb.top}px, 0)`,
              transition:
                "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), width 220ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        )}
        {courses.map((c) => {
          const active = c.id === selectedId;
          return (
            <button
              key={c.id}
              ref={(node) => {
                btnRefs.current[c.id] = node;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              title={c.title}
              onClick={() => onSelect(c.id)}
              className={`relative z-10 h-[36px] rounded-full px-3.5 text-[12.5px] transition-colors duration-100 ${
                active
                  ? "font-semibold text-white"
                  : "font-medium text-ink-2 hover:bg-white/65 hover:text-ink"
              }`}
            >
              {shortCourseLabel(c)}
            </button>
          );
        })}
      </div>
    </div>
  );
}

/** Khung chung: tiêu đề, chọn khóa kiểu Liquid Glass, trạng thái tải. */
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
      <div className="space-y-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">{title}</h1>
          <p className="mt-1 max-w-[760px] text-[13px] text-muted">{description}</p>
        </div>
        {list.length > 1 && (
          <LiquidCourseDock courses={list} selectedId={selected?.id} onSelect={select} />
        )}
      </div>

      {(courses.isPending || (list.length > 0 && !selected)) && (
        <div className="h-60 animate-pulse rounded-[24px] bg-white/80" />
      )}
      {!courses.isPending && list.length === 0 && (
        <section className="liquid-glass-card rounded-[24px] px-6 py-10 text-center text-[14px] text-muted">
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
      className="inline-flex h-[38px] items-center gap-2 rounded-full bg-ink px-4 text-[12.5px] font-medium text-white shadow-sm transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/50"
    >
      <IconRefresh size={15} className={busy ? "animate-spin" : ""} />
      {busy ? busyLabel : idleLabel}
    </button>
  );
}
