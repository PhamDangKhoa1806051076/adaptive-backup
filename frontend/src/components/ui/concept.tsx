import type { ReactNode } from "react";
import type { Level } from "../../lib/course";

export function Icon({ d, size = 16 }: { d: ReactNode; size?: number }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.7}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className="flex-none"
    >
      {d}
    </svg>
  );
}

export const ArrowRight = () => (
  <Icon size={15} d={<path d="M5 12h14M13 6l6 6-6 6" />} />
);
export const ArrowNE = () => <Icon size={12} d={<path d="M7 17 17 7M8 7h9v9" />} />;
export const Check = ({ size = 11 }: { size?: number }) => (
  <Icon size={size} d={<path d="M20 6 9 17l-5-5" />} />
);
export const PlayIcon = () => (
  <Icon
    size={15}
    d={
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M10 8.5v7l6-3.5z" fill="currentColor" stroke="none" />
      </>
    }
  />
);

/** Tiêu đề trang: nhãn mono + tiêu đề serif + dòng phụ. */
export function PageHead({
  over,
  title,
  sub,
  side,
}: {
  over: string;
  title: ReactNode;
  sub?: ReactNode;
  side?: ReactNode;
}) {
  return (
    <header className="flex flex-wrap items-end justify-between gap-6 border-b border-line pt-10 pb-6">
      <div className="min-w-0">
        <span className="kicker">{over}</span>
        <h1 className="mt-4 font-serif text-[2.4rem] leading-[1.1] font-medium tracking-tight sm:text-[2.8rem]">
          {title}
        </h1>
        {sub ? <p className="mt-2 max-w-[60ch] text-ink-2">{sub}</p> : null}
      </div>
      {side ? <div className="flex flex-wrap items-center gap-3">{side}</div> : null}
    </header>
  );
}

/** Tiêu đề từng khu: số thứ tự nghiêng mờ + nhãn + tiêu đề. */
export function SectionHead({
  no,
  over,
  title,
  side,
}: {
  no: string;
  over: string;
  title: string;
  side?: ReactNode;
}) {
  return (
    <div className="mb-7 grid grid-cols-[auto_1fr_auto] items-end gap-5 border-b border-line pb-5">
      <span className="font-serif text-5xl leading-[0.8] font-normal text-accent/20 italic">
        {no}
      </span>
      <div>
        <span className="kicker">{over}</span>
        <h2 className="mt-2.5 font-serif text-[2rem] leading-tight font-medium tracking-tight">
          {title}
        </h2>
      </div>
      <div className="pb-1 text-right">{side}</div>
    </div>
  );
}

function pie(cx: number, cy: number, r: number, f: number): string {
  const a = 2 * Math.PI * f;
  const x = cx + r * Math.sin(a);
  const y = cy - r * Math.cos(a);
  return `M${cx} ${cy} L${cx} ${cy - r} A${r} ${r} 0 ${f > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)} Z`;
}

/** Biểu tượng mức thành thạo, cùng kiểu với lộ trình ở trang chủ. */
export function LevelIcon({ level, size = 18 }: { level: Level; size?: number }) {
  const c = size / 2;
  const r = c - 1;
  return (
    <svg width={size} height={size} aria-hidden="true" className="flex-none">
      {level >= 3 ? (
        <>
          <circle
            cx={c}
            cy={c}
            r={r}
            fill={level === 4 ? "var(--color-accent-deep)" : "var(--color-accent-soft)"}
            stroke={level === 4 ? "var(--color-accent-deep)" : "var(--color-accent)"}
            strokeWidth={1.3}
          />
          <path
            d={`M${c - size * 0.2} ${c} l${size * 0.14} ${size * 0.14} l${size * 0.26} -${size * 0.28}`}
            fill="none"
            stroke={level === 4 ? "var(--color-paper-2)" : "var(--color-accent-deep)"}
            strokeWidth={1.6}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </>
      ) : (
        <>
          <circle
            cx={c}
            cy={c}
            r={r}
            fill="var(--color-paper-2)"
            stroke={level === 0 ? "var(--color-slate-300)" : "var(--color-accent)"}
            strokeWidth={1.2}
          />
          {level > 0 ? <path d={pie(c, c, r - 2.6, level / 3)} fill="var(--color-accent)" /> : null}
        </>
      )}
    </svg>
  );
}

export const primaryBtn =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl bg-accent px-5 py-3 text-[14px] font-semibold text-white transition hover:-translate-y-px hover:bg-accent-deep disabled:cursor-not-allowed disabled:opacity-60";
export const ghostBtn =
  "inline-flex cursor-pointer items-center justify-center gap-2 rounded-full border border-line bg-paper-2 px-4 py-2 text-[13px] font-medium text-ink transition hover:border-accent hover:text-accent-deep disabled:cursor-not-allowed disabled:opacity-60";
export const monoLink =
  "inline-flex items-center gap-1.5 font-mono text-[11.5px] tracking-wide text-accent-deep hover:underline";
