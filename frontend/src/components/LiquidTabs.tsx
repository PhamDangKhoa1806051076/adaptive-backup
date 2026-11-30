import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";

export interface SegmentedTabItem<T extends string> {
  value: T;
  label: string;
  badge?: string | number;
  icon?: ReactNode;
}

/**
 * Thanh chuyển tab dạng viên thuốc iOS Liquid Glass có con trỏ phát sáng trượt mượt.
 * Dùng chung cho lớp học LMS, bộ lọc kỹ năng, tab phân tích hành vi và luyện tập.
 */
export function LiquidSegmentedTabs<T extends string>({
  items,
  value,
  onChange,
  ariaLabel,
  size = "md",
  className = "",
}: {
  items: SegmentedTabItem<T>[];
  value: T;
  onChange: (next: T) => void;
  ariaLabel: string;
  size?: "sm" | "md";
  className?: string;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const measure = useCallback(() => {
    const el = btnRefs.current[value];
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
  }, [value]);

  useLayoutEffect(() => {
    measure();
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(dock);
    return () => ro.disconnect();
  }, [measure, items]);

  const heightCls = size === "sm" ? "h-[32px] px-3 text-[12px]" : "h-[38px] px-4 text-[13px]";

  return (
    <div className={`relative inline-flex max-w-full ${className}`}>
      <div
        ref={dockRef}
        role="tablist"
        aria-label={ariaLabel}
        className="liquid-glass-dock relative flex flex-wrap items-center gap-1 rounded-[22px] p-1"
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
        {items.map((item) => {
          const active = item.value === value;
          return (
            <button
              key={item.value}
              ref={(node) => {
                btnRefs.current[item.value] = node;
              }}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(item.value)}
              className={`relative z-10 inline-flex items-center gap-1.5 rounded-full transition-colors duration-100 ${heightCls} ${
                active
                  ? "font-semibold text-white"
                  : "font-medium text-ink-2 hover:bg-white/60 hover:text-ink"
              }`}
            >
              {item.icon}
              <span className="whitespace-nowrap">{item.label}</span>
              {item.badge !== undefined && (
                <span
                  className={`rounded-full px-1.5 py-0.5 text-[10.5px] leading-none ${
                    active ? "bg-white/25 text-white" : "bg-brand-soft/90 text-brand-ink"
                  }`}
                >
                  {item.badge}
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
}
