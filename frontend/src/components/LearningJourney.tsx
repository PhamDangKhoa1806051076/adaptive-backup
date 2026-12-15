import { Link } from "react-router-dom";
import { IconArrowRight } from "./Icons";
import { JOURNEY_STEPS, journeyLink, type JourneyKey } from "./journey";

/**
 * Thanh hành trình học với AI: học → luyện tập → hành vi → năng lực → lộ trình.
 * Đặt ở đầu các trang kết quả AI để người học luôn biết mình đang ở bước nào và đi tiếp đâu.
 */
export function JourneyBar({ current, courseId }: { current: JourneyKey; courseId?: number }) {
  const index = JOURNEY_STEPS.findIndex((s) => s.key === current);
  const next = JOURNEY_STEPS[index + 1];
  return (
    <nav
      aria-label="Hành trình học với AI"
      className="liquid-glass-card flex flex-wrap items-center gap-3 rounded-[22px] px-4 py-3 sm:px-5"
    >
      <ol className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5">
        {JOURNEY_STEPS.map((s, i) => {
          const Icon = s.icon;
          const active = i === index;
          const done = i < index;
          return (
            <li key={s.key} className="flex items-center gap-1.5">
              <Link
                to={journeyLink(s.to, courseId)}
                aria-current={active ? "step" : undefined}
                className={`inline-flex h-[34px] items-center gap-2 rounded-full px-3 text-[12px] transition ${
                  active
                    ? "liquid-glass-thumb font-semibold text-white"
                    : done
                      ? "bg-brand-soft/85 font-medium text-brand-ink hover:bg-brand-tint"
                      : "liquid-glass-pill text-ink-2 hover:text-brand-ink"
                }`}
              >
                <Icon size={15} className="shrink-0" />
                <span className="whitespace-nowrap">{s.label}</span>
              </Link>
              {i < JOURNEY_STEPS.length - 1 && (
                <span aria-hidden="true" className="hidden h-px w-3 bg-brand/25 sm:block" />
              )}
            </li>
          );
        })}
      </ol>
      {next && (
        <Link
          to={journeyLink(next.to, courseId)}
          className="inline-flex h-[36px] shrink-0 items-center gap-2 rounded-full bg-ink px-4 text-[12px] font-medium text-white shadow-xs transition hover:bg-black"
        >
          Tiếp theo: {next.label} <IconArrowRight size={14} />
        </Link>
      )}
    </nav>
  );
}
