import type { ReactNode } from "react";

interface CardProps {
  title?: string;
  description?: string;
  headerAction?: ReactNode;
  children: ReactNode;
  className?: string;
}

export function Card({
  title,
  description,
  headerAction,
  children,
  className = "",
}: CardProps) {
  const hasHeader = Boolean(title || description || headerAction);

  return (
    <section className={`panel overflow-hidden ${className}`.trim()}>
      {hasHeader ? (
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line px-6 py-5">
          <div className="min-w-0 flex-1">
            {title ? (
              <h2 className="font-serif text-[1.35rem] leading-tight font-medium text-ink">
                {title}
              </h2>
            ) : null}
            {description ? (
              <p className="mt-1 text-sm text-ink-2">{description}</p>
            ) : null}
          </div>
          {headerAction ? (
            <div className="shrink-0">{headerAction}</div>
          ) : null}
        </div>
      ) : null}
      <div className="px-6 py-5">{children}</div>
    </section>
  );
}
