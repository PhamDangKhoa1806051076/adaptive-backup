import type { ReactNode } from "react";
import { useNavigate } from "react-router-dom";
import type { ChapterView, Level, SkillView } from "../../lib/course";
import { LEVEL_LABELS } from "../../lib/course";

interface PathMapProps {
  chapters: ChapterView[];
  currentSkillId: number | null;
  onFinalClick: () => void;
}

const W = 1060;
const H = 262;
const YU = 86;
const YD = 162;
const R = 15;

function piePath(cx: number, cy: number, r: number, f: number): string {
  const a = 2 * Math.PI * f;
  const x = cx + r * Math.sin(a);
  const y = cy - r * Math.cos(a);
  const large = f > 0.5 ? 1 : 0;
  return `M${cx} ${cy} L${cx} ${cy - r} A${r} ${r} 0 ${large} 1 ${x.toFixed(1)} ${y.toFixed(1)} Z`;
}

function NodeShape({ level, cx, cy, current }: { level: Level; cx: number; cy: number; current: boolean }) {
  if (current) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={R + 7} fill="none" stroke="var(--color-accent)" strokeWidth={1.2} strokeDasharray="3 4">
          <animate attributeName="r" values={`${R + 5};${R + 9};${R + 5}`} dur="2.4s" repeatCount="indefinite" />
        </circle>
        <circle cx={cx} cy={cy} r={R} fill="var(--color-paper-2)" stroke="var(--color-accent)" strokeWidth={2.4} />
        <path d={`M${cx - 3.5} ${cy - 5.5} L${cx + 5.5} ${cy} L${cx - 3.5} ${cy + 5.5} Z`} fill="var(--color-accent)" />
      </g>
    );
  }
  if (level === 3) {
    return (
      <g>
        <circle cx={cx} cy={cy} r={R} fill="var(--color-accent-soft)" stroke="var(--color-accent)" strokeWidth={1.6} />
        <path d={`M${cx - 5} ${cy} l3.5 3.5 l6.5 -7`} fill="none" stroke="var(--color-accent-deep)" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      </g>
    );
  }
  return (
    <g>
      <circle
        cx={cx}
        cy={cy}
        r={R}
        fill="var(--color-paper-2)"
        stroke={level === 0 ? "var(--color-slate-300)" : "var(--color-accent)"}
        strokeWidth={1.4}
      />
      {level > 0 ? <path d={piePath(cx, cy, R - 3.5, level / 3)} fill="var(--color-accent)" /> : null}
    </g>
  );
}

export function PathMap({ chapters, currentSkillId, onFinalClick }: PathMapProps) {
  const navigate = useNavigate();
  const nodes: SkillView[] = chapters.flatMap((c) => c.skills);
  const count = nodes.length + 1;
  const x0 = 50;
  const x1 = W - 56;
  const xs = Array.from({ length: count }, (_, i) => x0 + (i * (x1 - x0)) / Math.max(1, count - 1));
  const ys = xs.map((_, i) => (i % 2 === 0 ? YU : YD));

  let curIndex = nodes.findIndex((n) => n.skill.id === currentSkillId);
  if (curIndex < 0) {
    let lastActive = -1;
    nodes.forEach((n, i) => {
      if (n.level > 0) lastActive = i;
    });
    curIndex = lastActive;
  }

  const seg = (a: number, b: number) => {
    let d = `M${xs[a].toFixed(1)} ${ys[a]}`;
    for (let i = a; i < b; i += 1) {
      const dx = (xs[i + 1] - xs[i]) / 2;
      d += ` C${(xs[i] + dx).toFixed(1)} ${ys[i]} ${(xs[i + 1] - dx).toFixed(1)} ${ys[i + 1]} ${xs[i + 1].toFixed(1)} ${ys[i + 1]}`;
    }
    return d;
  };

  const half = (xs[1] - xs[0]) / 2 - 6;
  const starts = chapters.map((_, ci) =>
    chapters.slice(0, ci).reduce((acc, c) => acc + c.skills.length, 0)
  );
  const brackets = chapters.map((c, ci) => {
    const a = starts[ci];
    const b = a + c.skills.length - 1;
    const hasCurrent = c.skills.some((s) => s.skill.id === currentSkillId);
    return { c, xa: xs[a] - half, xb: xs[b] + half, hasCurrent };
  });

  const label = (i: number, title: string, meta: string) => {
    const up = ys[i] === YU;
    return up ? (
      <>
        <text x={xs[i]} y={ys[i] - 44} textAnchor="middle" className="fill-ink-3 font-mono text-[9.5px] font-medium tracking-[0.06em]">{meta}</text>
        <text x={xs[i]} y={ys[i] - 28} textAnchor="middle" className="fill-ink text-[12.5px] font-semibold">{title}</text>
      </>
    ) : (
      <>
        <text x={xs[i]} y={ys[i] + 38} textAnchor="middle" className="fill-ink text-[12.5px] font-semibold">{title}</text>
        <text x={xs[i]} y={ys[i] + 53} textAnchor="middle" className="fill-ink-3 font-mono text-[9.5px] font-medium tracking-[0.06em]">{meta}</text>
      </>
    );
  };

  const last = count - 1;

  return (
    <div className="-mx-2 overflow-x-auto px-2">
      <svg viewBox={`0 0 ${W} ${H}`} className="block w-full min-w-[860px]" role="img" aria-label="Lộ trình các bài trong khóa học">
        {curIndex >= 0 ? (
          <>
            <path d={seg(curIndex, last)} fill="none" stroke="var(--color-slate-300)" strokeWidth={1.4} strokeDasharray="2 5" strokeLinecap="round" />
            <path d={seg(0, curIndex)} fill="none" stroke="var(--color-accent)" strokeWidth={2.2} strokeLinecap="round" />
          </>
        ) : (
          <path d={seg(0, last)} fill="none" stroke="var(--color-slate-300)" strokeWidth={1.4} strokeDasharray="2 5" strokeLinecap="round" />
        )}

        {nodes.map((n, i) => {
          const current = i === curIndex && n.skill.id === currentSkillId;
          const meta = current ? "ĐANG HỌC" : LEVEL_LABELS[n.level].toUpperCase();
          const go = () => {
            if (n.lesson) navigate(`/lessons/${n.lesson.id}`);
            else navigate("/practice");
          };
          return (
            <g
              key={n.skill.id}
              role="link"
              tabIndex={0}
              aria-label={`${n.short}: ${LEVEL_LABELS[n.level]}`}
              onClick={go}
              onKeyDown={(e) => {
                if (e.key === "Enter") go();
              }}
              className="cursor-pointer outline-none [&:hover_text:last-of-type]:fill-accent [&:focus-visible_circle]:stroke-[2.6]"
            >
              <circle cx={xs[i]} cy={ys[i]} r={R + 10} fill="transparent" />
              <NodeShape level={n.level} cx={xs[i]} cy={ys[i]} current={current} />
              {label(i, n.short, meta)}
            </g>
          );
        })}

        <g
          role="link"
          tabIndex={0}
          aria-label="Luyện tổng hợp 10 câu"
          onClick={onFinalClick}
          onKeyDown={(e) => {
            if (e.key === "Enter") onFinalClick();
          }}
          className="cursor-pointer outline-none"
        >
          <circle cx={xs[last]} cy={ys[last]} r={R} fill="var(--color-gold)" />
          <circle cx={xs[last]} cy={ys[last]} r={7} fill="none" stroke="#fff" strokeWidth={1.6} />
          <circle cx={xs[last]} cy={ys[last]} r={2} fill="#fff" />
          {label(last, "Tổng hợp", "10 CÂU · TRỘN")}
        </g>

        {brackets.map(({ c, xa, xb, hasCurrent }) => (
          <g key={c.no}>
            <path
              d={`M${xa.toFixed(1)} 230 V236 H${xb.toFixed(1)} V230`}
              fill="none"
              stroke={hasCurrent ? "var(--color-accent)" : "var(--color-slate-300)"}
              strokeWidth={1}
            />
            <text
              x={(xa + xb) / 2}
              y={252}
              textAnchor="middle"
              className={`font-mono text-[9.5px] font-medium tracking-[0.1em] ${hasCurrent ? "fill-accent-deep" : "fill-ink-2"}`}
            >
              {`CH.${c.no} ${c.short.toUpperCase()}`}
            </text>
          </g>
        ))}
      </svg>
    </div>
  );
}

export function PathLegend() {
  const item = (svg: ReactNode, text: string) => (
    <span className="inline-flex items-center gap-1.5 font-mono text-[10px] text-ink-2">
      <svg width="12" height="12" aria-hidden="true">{svg}</svg>
      {text}
    </span>
  );
  return (
    <div className="flex flex-wrap gap-3.5">
      {item(<><circle cx="6" cy="6" r="5.2" fill="var(--color-accent-soft)" stroke="var(--color-accent)" /><path d="M3.5 6 l1.8 1.8 l3.2 -3.4" fill="none" stroke="var(--color-accent-deep)" strokeWidth="1.3" /></>, "thành thạo")}
      {item(<><circle cx="6" cy="6" r="5.2" fill="none" stroke="var(--color-accent)" /><path d={piePath(6, 6, 3.6, 2 / 3)} fill="var(--color-accent)" /></>, "quen")}
      {item(<><circle cx="6" cy="6" r="5.2" fill="none" stroke="var(--color-accent)" /><path d={piePath(6, 6, 3.6, 1 / 3)} fill="var(--color-accent)" /></>, "đã làm")}
      {item(<circle cx="6" cy="6" r="5.2" fill="none" stroke="var(--color-slate-300)" />, "chưa học")}
      {item(<circle cx="6" cy="6" r="4.6" fill="none" stroke="var(--color-accent)" strokeWidth="2" />, "đang học")}
    </div>
  );
}
