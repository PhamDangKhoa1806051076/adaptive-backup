import { useState, type ReactNode } from "react";
import { IconChevronDown, IconChevronRight } from "./Icons";

/**
 * Nhánh Chương trong sơ đồ cây học liệu giáo dục phong cách Liquid Glass:
 * đóng/mở gọn gàng, có đường nối trục dọc dẫn xuống các bài học bên trong.
 */
export function TreeUnitBranch({
  position,
  title,
  countLabel,
  defaultOpen = true,
  withConnector = false,
  open: controlledOpen,
  onToggle,
  children,
}: {
  position: number;
  title: string;
  countLabel: string;
  defaultOpen?: boolean;
  withConnector?: boolean;
  open?: boolean;
  onToggle?: () => void;
  children: ReactNode;
}) {
  const [internalOpen, setInternalOpen] = useState(defaultOpen);
  const isOpen = controlledOpen ?? internalOpen;
  const handleToggle = onToggle ?? (() => setInternalOpen((v) => !v));

  return (
    <div className="relative">
      {withConnector && (
        <span
          aria-hidden="true"
          className="absolute -left-4 top-[19px] h-px w-3.5 bg-brand/25 sm:-left-6 sm:w-5"
        />
      )}

      <button
        type="button"
        aria-expanded={isOpen}
        onClick={handleToggle}
        className="flex w-full items-center justify-between gap-2 rounded-[14px] px-2.5 py-2 text-left transition hover:bg-white/75"
      >
        <span className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-[8px] bg-white/85 text-muted shadow-2xs">
            {isOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
          </span>
          <span className="shrink-0 rounded-full bg-brand-soft/90 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-[0.04em] text-brand-ink">
            Chương {position}
          </span>
          <span className="min-w-0 text-[13.5px] font-semibold leading-snug text-ink">{title}</span>
        </span>
        <span className="shrink-0 rounded-full bg-white/75 px-2.5 py-0.5 text-[11px] font-medium text-muted">
          {countLabel}
        </span>
      </button>

      {isOpen && (
        <ul className="ml-3 mt-1.5 space-y-2 border-l-2 border-brand/20 pl-4 sm:pl-5">
          {children}
        </ul>
      )}
    </div>
  );
}

/** Một lá Bài học nối từ trục dọc của Chương. */
export function TreeLeafItem({ children }: { children: ReactNode }) {
  return (
    <li className="relative">
      <span
        aria-hidden="true"
        className="absolute -left-4 top-[22px] h-px w-3.5 bg-brand/25 sm:-left-5 sm:w-4"
      />
      {children}
    </li>
  );
}
