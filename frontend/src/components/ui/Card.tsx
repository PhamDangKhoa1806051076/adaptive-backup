import type { ReactNode } from "react";

interface CardProps {
  title?: string;
  description?: string;
  icon?: ReactNode;
  badge?: ReactNode;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  noPadding?: boolean;
}

export function Card({
  title,
  description,
  icon,
  badge,
  headerAction,
  children,
  className = "",
  bodyClassName = "",
  noPadding = false,
}: CardProps) {
  const hasHeader = Boolean(title || description || headerAction || icon || badge);

  return (
    <section
      className={`rounded-2xl border border-slate-200/80 bg-white shadow-[0_1px_3px_0_rgba(15,23,42,0.03),0_1px_2px_-1px_rgba(15,23,42,0.03)] ${className}`.trim()}
    >
      {hasHeader ? (
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-100 px-5 py-4 sm:px-6 sm:py-5">
          <div className="flex min-w-0 flex-1 items-start gap-3.5">
            {icon ? (
              <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-indigo-50 text-indigo-600 ring-1 ring-indigo-500/10">
                {icon}
              </div>
            ) : null}
            <div className="min-w-0 flex-1">
              {title || badge ? (
                <div className="flex flex-wrap items-center gap-2.5">
                  {title ? (
                    <h2 className="text-base font-bold tracking-tight text-slate-900 sm:text-lg">
                      {title}
                    </h2>
                  ) : null}
                  {badge}
                </div>
              ) : null}
              {description ? (
                <p className="mt-1 text-xs text-slate-500 sm:text-sm">
                  {description}
                </p>
              ) : null}
            </div>
          </div>
          {headerAction ? (
            <div className="shrink-0">{headerAction}</div>
          ) : null}
        </div>
      ) : null}
      <div
        className={`${noPadding ? "" : "px-5 py-5 sm:px-6"} ${bodyClassName}`.trim()}
      >
        {children}
      </div>
    </section>
  );
}
