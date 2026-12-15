import { useState, type MouseEvent } from "react";
import type { TrackMatrixOut, TrackNode, TrackRing } from "../api/types";
import { RING_LABEL, RING_STYLE, shortName } from "./trackMeta";

const SIZE = 880;
const C = SIZE / 2;
const CENTER_R = 68;
// 4 vòng đồng tâm kích thước đều nhau tuyệt đối (mỗi dải rộng đúng 68px: 124 → 192 → 260 → 328 → 396)
const RING_INNER = 124;
const RADIUS: Record<TrackRing, number> = {
  completed: 158,
  near: 226,
  mid: 294,
  far: 362,
};
const BORDER: Record<TrackRing, number> = {
  completed: 192,
  near: 260,
  mid: 328,
  far: 396,
};
const PARALLAX: Record<TrackRing, number> = {
  completed: 2.5,
  near: 4.5,
  mid: 6.5,
  far: 8.5,
};
const RING_STROKE: Record<TrackRing, { idle: string; glow: string; band: string }> = {
  completed: { idle: "#a6dac8", glow: "#27836b", band: "rgb(232 244 239 / 0.55)" },
  near: { idle: "#bdb0fa", glow: "#7561e7", band: "rgb(241 237 255 / 0.52)" },
  mid: { idle: "#a0d0e8", glow: "#3f8fb4", band: "rgb(234 245 250 / 0.52)" },
  far: { idle: "#d2cce2", glow: "#8c84a3", band: "rgb(247 246 251 / 0.65)" },
};
const GLOW_FILTER: Record<TrackRing, string> = {
  completed: "url(#map-glow-ok)",
  near: "url(#map-glow-brand)",
  mid: "url(#map-glow-sky)",
  far: "url(#map-glow-muted)",
};

const NODE_W = 106;
const NODE_H = 44;

function basePosition(node: TrackNode) {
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
    if (last !== undefined && (last + " " + w).length <= width) {
      lines[lines.length - 1] = `${last} ${w}`;
    } else {
      lines.push(w);
    }
  }
  return lines.length > 2 ? [lines[0], clip(lines.slice(1).join(" "), width + 2)] : lines;
}

/** Rút ngắn tên cho vừa thẻ nút. */
function clip(text: string, max = 15): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

/**
 * Bản đồ đồng tâm Gần – Xa tương tác động:
 * - 4 vòng tròn đồng tâm kích thước bằng nhau (mỗi dải 68px), nét dày rõ ràng.
 * - Nút chuyển động nhẹ nhàng (parallax + nổi nhẹ), phát sáng khi di chuột / chọn kèm dòng chảy
 *   mũi tên tiên quyết và làm nổi bật vòng chứa môn đang xem.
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
  const [hoveredId, setHoveredId] = useState<number | null>(null);
  const [tilt, setTilt] = useState({ x: 0, y: 0 });

  const focusId = hoveredId ?? selectedId;
  const focusNode = matrix.nodes.find((n) => n.course_id === focusId) ?? null;
  const activeRing = focusNode?.ring ?? null;

  const relatedIds = new Set<number>();
  if (focusId !== null) {
    relatedIds.add(focusId);
    for (const e of matrix.edges) {
      if (e.from_course_id === focusId) relatedIds.add(e.to_course_id);
      if (e.to_course_id === focusId) relatedIds.add(e.from_course_id);
    }
  }

  const pos = new Map(
    matrix.nodes.map((n) => {
      const p = basePosition(n);
      const depth = PARALLAX[n.ring];
      return [n.course_id, { x: p.x + tilt.x * depth, y: p.y + tilt.y * depth }];
    })
  );

  // Khe mở sạch giữa môn đỉnh (270°) và môn góc 315° để đặt nhãn vòng không chạm nút
  const labelRad = (292.5 * Math.PI) / 180;

  const handleMouseMove = (ev: MouseEvent<SVGSVGElement>) => {
    const rect = ev.currentTarget.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((ev.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((ev.clientY - rect.top) / rect.height - 0.5) * 2;
    setTilt({ x: Math.max(-1, Math.min(1, nx)), y: Math.max(-1, Math.min(1, ny)) });
  };

  const resetInteraction = () => {
    setHoveredId(null);
    setTilt({ x: 0, y: 0 });
  };

  return (
    <svg
      viewBox={`0 0 ${SIZE} ${SIZE}`}
      className="h-auto w-full select-none"
      role="img"
      aria-label={`Bản đồ gần xa của mục tiêu ${matrix.track.title}`}
      onMouseMove={handleMouseMove}
      onMouseLeave={resetInteraction}
    >
      <defs>
        <radialGradient id="map-center-grad" cx="35%" cy="28%" r="72%">
          <stop offset="0%" stopColor="#9d8cfa" />
          <stop offset="55%" stopColor="#7561e7" />
          <stop offset="100%" stopColor="#5843d4" />
        </radialGradient>

        <filter id="map-glow-brand" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#7561e7" floodOpacity="0.48" />
        </filter>
        <filter id="map-glow-ok" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#27836b" floodOpacity="0.42" />
        </filter>
        <filter id="map-glow-sky" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="0" stdDeviation="7" floodColor="#3f8fb4" floodOpacity="0.42" />
        </filter>
        <filter id="map-glow-muted" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="0" stdDeviation="6" floodColor="#6f6c7c" floodOpacity="0.32" />
        </filter>
        <filter id="map-glow-center" x="-40%" y="-40%" width="180%" height="180%">
          <feDropShadow dx="0" dy="6" stdDeviation="12" floodColor="#7561e7" floodOpacity="0.38" />
        </filter>

        {(["ok", "off", "hot"] as const).map((k) => (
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
            <path
              d="M0,0 L10,5 L0,10 z"
              fill={k === "ok" ? "#27836b" : k === "hot" ? "#7561e7" : "#ada7bc"}
            />
          </marker>
        ))}
      </defs>

      {/* 4 dải vòng tròn đồng tâm đều nhau (mỗi dải 68px) với nét viền dày & phát sáng khi tương tác */}
      {(["far", "mid", "near", "completed"] as const).map((ring) => {
        const isLit = activeRing === ring;
        const rs = RING_STROKE[ring];
        const depth = PARALLAX[ring] * 0.35;
        return (
          <g
            key={ring}
            style={{
              transform: `translate(${tilt.x * depth}px, ${tilt.y * depth}px)`,
              transition: "transform 280ms ease-out",
            }}
          >
            {/* Dải màu mờ đều bề rộng 68px */}
            <circle
              cx={C}
              cy={C}
              r={RADIUS[ring]}
              fill="none"
              stroke={rs.band}
              strokeWidth={66}
            />
            {/* Đường viền ngoài dày, sáng lên khi di chuột vào môn trên vòng */}
            <circle
              cx={C}
              cy={C}
              r={BORDER[ring]}
              fill="none"
              stroke={isLit ? rs.glow : rs.idle}
              strokeWidth={isLit ? 4.5 : 3}
              strokeOpacity={isLit ? 0.85 : 0.72}
              strokeDasharray={ring === "far" ? "8 7" : undefined}
              filter={isLit ? GLOW_FILTER[ring] : undefined}
              style={{ transition: "stroke 240ms ease, stroke-width 240ms ease, stroke-opacity 240ms ease" }}
            />
            {ring !== "completed" && (
              <text
                x={C + (BORDER[ring] - 11) * Math.cos(labelRad)}
                y={C + (BORDER[ring] - 11) * Math.sin(labelRad)}
                textAnchor="start"
                fill={isLit ? rs.glow : "#7c778b"}
                fontSize="11.5"
                fontWeight={isLit ? "600" : "500"}
                style={{ transition: "fill 220ms ease" }}
              >
                {RING_LABEL[ring]}
              </text>
            )}
          </g>
        );
      })}
      {/* Đường viền trong cùng tách khu vực tâm với vòng Đã vững */}
      <circle
        cx={C}
        cy={C}
        r={RING_INNER}
        fill="#ffffff"
        fillOpacity={0.85}
        stroke="#dcece6"
        strokeWidth={2.5}
      />

      {/* Mũi tên tiên quyết: phát sáng & chạy luồng năng lượng khi nối với môn đang chọn / di chuột */}
      {matrix.edges.map((e) => {
        const a = pos.get(e.from_course_id);
        const b = pos.get(e.to_course_id);
        if (!a || !b) return null;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const len = Math.hypot(dx, dy) || 1;
        const ux = dx / len;
        const uy = dy / len;
        const tx = Math.abs(ux) > 1e-6 ? (NODE_W / 2 + 4) / Math.abs(ux) : Infinity;
        const ty = Math.abs(uy) > 1e-6 ? (NODE_H / 2 + 4) / Math.abs(uy) : Infinity;
        const shrink = Math.min(len / 2, tx, ty);
        const x2 = b.x - ux * shrink;
        const y2 = b.y - uy * shrink;

        const highlight =
          focusId !== null && (e.from_course_id === focusId || e.to_course_id === focusId);
        const strokeColor = e.satisfied ? "#27836b" : highlight ? "#7561e7" : "#b5b0c4";
        const marker = e.satisfied ? "ok" : highlight ? "hot" : "off";
        return (
          <g key={`${e.from_course_id}-${e.to_course_id}`}>
            <line
              x1={a.x}
              y1={a.y}
              x2={x2}
              y2={y2}
              stroke={strokeColor}
              strokeWidth={highlight ? 3.4 : 2.2}
              strokeDasharray={e.satisfied ? undefined : "7 5"}
              markerEnd={`url(#arrow-${marker})`}
              opacity={focusId === null || highlight ? 0.95 : 0.35}
              filter={highlight ? (e.satisfied ? "url(#map-glow-ok)" : "url(#map-glow-brand)") : undefined}
              className={highlight && !e.satisfied ? "map-edge-flow transition-opacity duration-200" : "transition-opacity duration-200"}
            />
            {highlight && e.satisfied && (
              <line
                x1={a.x}
                y1={a.y}
                x2={x2}
                y2={y2}
                stroke="#b9f3df"
                strokeWidth={2}
                strokeDasharray="6 18"
                strokeLinecap="round"
                className="map-edge-flow pointer-events-none"
              />
            )}
          </g>
        );
      })}

      {/* Tâm bản đồ: mục tiêu với hiệu ứng sóng radar mềm */}
      <g
        style={{
          transform: `translate(${tilt.x * 1.6}px, ${tilt.y * 1.6}px)`,
          transition: "transform 260ms ease-out",
        }}
      >
        <circle
          cx={C}
          cy={C}
          r={CENTER_R}
          fill="none"
          stroke="#7561e7"
          strokeWidth={2.5}
          className="map-center-pulse"
        />
        <circle
          cx={C}
          cy={C}
          r={CENTER_R}
          fill="url(#map-center-grad)"
          filter="url(#map-glow-center)"
        />
        {/* Vệt sáng kính (specular rim) trên tâm */}
        <circle
          cx={C}
          cy={C}
          r={CENTER_R - 2}
          fill="none"
          stroke="#ffffff"
          strokeOpacity={0.38}
          strokeWidth={1.6}
        />
        <text x={C} y={C - 17} textAnchor="middle" fill="#fff" fontSize="10" opacity="0.88">
          {matrix.track.kind === "major" ? "CHUYÊN NGÀNH" : "VAI TRÒ"}
        </text>
        {wrap(matrix.track.title).map((line, i, lines) => (
          <text
            key={line}
            x={C}
            y={C + 12 + (i - (lines.length - 1) / 2) * 16}
            textAnchor="middle"
            fill="#fff"
            fontSize="13.5"
            fontWeight="600"
          >
            {line}
          </text>
        ))}
      </g>

      {/* Các nút môn học động: nổi nhẹ, phát sáng khi di chuột/chọn */}
      {matrix.nodes.map((n, index) => {
        const p = pos.get(n.course_id)!;
        const s = RING_STYLE[n.ring];
        const isSelected = n.course_id === selectedId;
        const isHovered = n.course_id === hoveredId;
        const isActive = isSelected || isHovered;
        const isRelated = focusId === null || relatedIds.has(n.course_id);
        const scale = isHovered ? 1.07 : isSelected ? 1.04 : 1;

        return (
          <g
            key={n.course_id}
            style={{
              transform: `translate(${p.x}px, ${p.y}px) scale(${scale})`,
              transition: "transform 280ms cubic-bezier(0.22, 1, 0.36, 1), opacity 220ms ease",
              opacity: isRelated ? 1 : 0.56,
            }}
            onClick={() => onSelect(n.course_id)}
            onMouseEnter={() => setHoveredId(n.course_id)}
            onMouseLeave={() => setHoveredId((prev) => (prev === n.course_id ? null : prev))}
            onFocus={() => setHoveredId(n.course_id)}
            onBlur={() => setHoveredId((prev) => (prev === n.course_id ? null : prev))}
            onKeyDown={(ev) => {
              if (ev.key === "Enter" || ev.key === " ") {
                ev.preventDefault();
                onSelect(n.course_id);
              }
            }}
            role="button"
            tabIndex={0}
            aria-label={`${n.subject_code} ${shortName(n)}, ${RING_LABEL[n.ring]}`}
            aria-pressed={isSelected}
            className="cursor-pointer outline-none"
          >
            <g
              className={`map-node-float ${isActive ? "map-node-float-paused" : ""}`}
              style={{ animationDelay: `${(index % 4) * 0.6}s` }}
            >
              <g
                transform={`translate(${-NODE_W / 2}, ${-NODE_H / 2})`}
                filter={isActive ? GLOW_FILTER[n.ring] : undefined}
              >
                {isSelected && (
                  <rect
                    x={-5}
                    y={-5}
                    width={NODE_W + 10}
                    height={NODE_H + 10}
                    rx={18}
                    fill="none"
                    stroke={RING_STROKE[n.ring].glow}
                    strokeOpacity={0.34}
                    strokeWidth={5}
                  />
                )}
                <rect
                  width={NODE_W}
                  height={NODE_H}
                  rx={14}
                  fill={s.fill}
                  stroke={isActive ? RING_STROKE[n.ring].glow : s.stroke}
                  strokeWidth={isActive ? 2.4 : n.ring === "near" ? 2.1 : 1.6}
                  strokeDasharray={s.dashed && !isActive ? "5 4" : undefined}
                />
                {/* Vệt sáng kính phía trên thẻ nút */}
                <line
                  x1={14}
                  y1={2}
                  x2={NODE_W - 14}
                  y2={2}
                  stroke="#ffffff"
                  strokeOpacity={0.85}
                  strokeWidth={1.4}
                  strokeLinecap="round"
                />
                <text x={12} y={18} fontSize="12" fontWeight="700" fill={s.text}>
                  {n.subject_code}
                </text>
                <text x={12} y={34} fontSize="11" fill={s.text}>
                  {clip(shortName(n))}
                </text>
                {n.readiness === "locked" && (
                  <g
                    transform={`translate(${NODE_W - 22}, 7)`}
                    fill="none"
                    stroke={s.text}
                    strokeWidth="1.6"
                  >
                    <rect x="1" y="6" width="11" height="8" rx="2" />
                    <path d="M3.5 6V4a3 3 0 0 1 6 0v2" />
                  </g>
                )}
                {n.ring === "completed" && (
                  <path
                    d={`M${NODE_W - 22} 14 l4 4 l8 -8`}
                    fill="none"
                    stroke="#27836b"
                    strokeWidth="2.3"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                )}
              </g>
            </g>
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
          className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1 ${RING_STYLE[ring].chip}`}
        >
          <span
            className="h-2 w-2 rounded-full"
            style={{ backgroundColor: RING_STROKE[ring].glow }}
          />
          {RING_LABEL[ring]}
        </span>
      ))}
    </div>
  );
}
