import type { TrackMatrixOut, TrackNode, TrackRing } from "../api/types";
import { RING_LABEL, RING_STYLE, shortName } from "./trackMeta";

const SIZE = 840;
const C = SIZE / 2;
// Bán kính đặt nút theo vòng; môn đã vững nằm sát tâm (đủ rộng để không chồng góc ở mọi góc 45°)
const RADIUS: Record<TrackRing, number> = { completed: 156, near: 222, mid: 288, far: 354 };
// Viền mỗi vùng: nửa khoảng giữa hai bán kính đặt nút
const BORDER: Record<TrackRing, number> = { completed: 189, near: 255, mid: 321, far: 388 };
const NODE_W = 104;
const NODE_H = 44;
const CENTER_R = 60;

function position(node: TrackNode) {
  const a = (node.angle_deg * Math.PI) / 180;
  const r = RADIUS[node.ring];
  return { x: C + r * Math.cos(a), y: C + r * Math.sin(a) };
}

/** Chia tên mục tiêu thành tối đa 2 dòng cho vừa vòng tròn tâm. */
function wrap(title: string, width = 12): string[] {
  const words = title.split(" ");
  const lines: string[] = [];
  for (const w of words) {
    const last = lines[lines.length - 1];
    if (last !== undefined && (last + " " + w).length <= width) lines[lines.length - 1] = `${last} ${w}`;
    else lines.push(w);
  }
  return lines.length > 2 ? [lines[0], clip(lines.slice(1).join(" "), width + 2)] : lines;
}

/** Rút ngắn tên cho vừa thẻ nút. */
function clip(text: string, max = 15): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Bản đồ đồng tâm Gần – Xa: tâm là mục tiêu, môn càng gần tâm càng nên học sớm.
 * Mũi tên nối môn tiên quyết → môn được mở khóa (xanh liền: đã đủ, xám đứt: còn thiếu).
 */
export function ProximityMap({
  matrix,
  selectedId,
  onSelect,
}: {
  matrix: TrackMatrixOut;
  selectedId: number | null;
  onSelect: (courseId: number) => void;
}) {
  const pos = new Map(matrix.nodes.map((n) => [n.course_id, position(n)]));
  // Khe trống: giữa môn ở đỉnh (270°) và môn kế tiếp theo chiều kim đồng hồ
  const next = Math.min(
    ...matrix.nodes.map((n) => ((n.angle_deg - 270 + 360) % 360) || 360),
    360
  );
  const labelRad = ((270 + next / 2) * Math.PI) / 180;

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Bản đồ gần xa của mục tiêu ${matrix.track.title}`}
    >
      <defs>
        {(["ok", "off"] as const).map((k) => (
          <marker
            key={k}
            id={`arrow-${k}`}
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0,0 L10,5 L0,10 z" fill={k === "ok" ? "#27836b" : "#b9b4c6"} />
          </marker>
        ))}
      </defs>

      {/* Ba vòng gần – giữa – xa */}
      {(["far", "mid", "near"] as const).map((ring) => (
        <g key={ring}>
          <circle
            cx={C}
            cy={C}
            r={BORDER[ring]}
            fill={ring === "near" ? "#faf9ff" : ring === "mid" ? "#fbfdfe" : "#ffffff"}
            stroke="#e7e4ef"
            strokeDasharray={ring === "far" ? "4 6" : undefined}
          />
          {/* Nhãn vòng đặt ở khe giữa hai môn kề đỉnh để không bị thẻ môn che */}
          <text
            x={C + (BORDER[ring] - 14) * Math.cos(labelRad)}
            y={C + (BORDER[ring] - 14) * Math.sin(labelRad) + 4}
            textAnchor="start"
            fill="#918b9b"
            fontSize="12"
          >
            {RING_LABEL[ring]}
          </text>
        </g>
      ))}
      <circle cx={C} cy={C} r={BORDER.completed} fill="#f6fbf9" stroke="#d6ebe3" />

      {/* Mũi tên tiên quyết, vẽ dưới các nút */}
      {matrix.edges.map((e) => {
        const a = pos.get(e.from_course_id);
        const b = pos.get(e.to_course_id);
        if (!a || !b) return null;
        // Dừng mũi tên đúng mép thẻ nút đích (giao tia với hình chữ nhật + đệm 3px)
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const tx = Math.abs(ux) > 1e-6 ? (NODE_W / 2 + 3) / Math.abs(ux) : Infinity;
        const ty = Math.abs(uy) > 1e-6 ? (NODE_H / 2 + 3) / Math.abs(uy) : Infinity;
        const shrink = Math.min(len / 2, tx, ty);
        const highlight =
          selectedId !== null && (e.from_course_id === selectedId || e.to_course_id === selectedId);
        return (
          <line
            key={`${e.from_course_id}-${e.to_course_id}`}
            x1={a.x}
            y1={a.y}
            x2={b.x - ux * shrink}
            y2={b.y - uy * shrink}
            stroke={e.satisfied ? "#27836b" : "#b9b4c6"}
            strokeWidth={highlight ? 3 : 1.8}
            strokeDasharray={e.satisfied ? undefined : "6 5"}
            markerEnd={`url(#arrow-${e.satisfied ? "ok" : "off"})`}
            opacity={selectedId === null || highlight ? 1 : 0.45}
            className="transition-opacity duration-200"
          />
        );
      })}

      {/* Tâm: mục tiêu */}
      <circle cx={C} cy={C} r={CENTER_R} fill="#7561e7" />
      <text x={C} y={C - 16} textAnchor="middle" fill="#fff" fontSize="10" opacity="0.85">
        {matrix.track.kind === "major" ? "CHUYÊN NGÀNH" : "VAI TRÒ"}
      </text>
      {wrap(matrix.track.title).map((line, i, lines) => (
        <text
          key={line}
          x={C}
          y={C + 12 + (i - (lines.length - 1) / 2) * 15}
          textAnchor="middle"
          fill="#fff"
          fontSize="13"
          fontWeight="600"
        >
          {line}
        </text>
      ))}

      {/* Các môn */}
      {matrix.nodes.map((n) => {
        const p = pos.get(n.course_id)!;
        const s = RING_STYLE[n.ring];
        const selected = n.course_id === selectedId;
        return (
          <g
            key={n.course_id}
            style={{
              transform: `translate(${p.x - NODE_W / 2}px, ${p.y - NODE_H / 2}px)`,
              transition: "transform 280ms ease",
            }}
            onClick={() => onSelect(n.course_id)}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                onSelect(n.course_id);
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={`${n.subject_code} ${shortName(n)}, ${RING_LABEL[n.ring]}`}
            aria-pressed={selected}
            className="cursor-pointer outline-none"
          >
            {selected && (
              <rect
                x={-5}
                y={-5}
                width={NODE_W + 10}
                height={NODE_H + 10}
                rx={18}
                fill="none"
                stroke="#7561e7"
                strokeOpacity={0.35}
                strokeWidth={6}
              />
            )}
            <rect
              width={NODE_W}
              height={NODE_H}
              rx={14}
              fill={s.fill}
              stroke={selected ? "#5b47d6" : s.stroke}
              strokeWidth={n.ring === "near" || selected ? 2 : 1.4}
              strokeDasharray={s.dashed && !selected ? "5 4" : undefined}
            />
            <text x={12} y={19} fontSize="12" fontWeight="700" fill={s.text}>
              {n.subject_code}
            </text>
            <text x={12} y={35} fontSize="11" fill={s.text}>
              {clip(shortName(n))}
            </text>
            {n.readiness === "locked" && (
              <g transform={`translate(${NODE_W - 22}, 8)`} fill="none" stroke={s.text} strokeWidth="1.6">
                <rect x="1" y="6" width="11" height="8" rx="2" />
                <path d="M3.5 6V4a3 3 0 0 1 6 0v2" />
              </g>
            )}
            {n.ring === "completed" && (
              <path
                d={`M${NODE_W - 22} 15 l4 4 l8 -8`}
                fill="none"
                stroke="#27836b"
                strokeWidth="2.2"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}
          </g>
        );
      })}
    </svg>
  );
}

/** Chú thích màu 4 trạng thái. */
export function RingLegend() {
  return (
    <div className="flex flex-wrap gap-2 text-[12px]">
      {(["near", "mid", "far", "completed"] as const).map((ring) => (
        <span
          key={ring}
          className={`inline-flex items-center rounded-full border px-3 py-1 ${RING_STYLE[ring].chip}`}
        >
          {RING_LABEL[ring]}
        </span>
      ))}
    </div>
  );
}
