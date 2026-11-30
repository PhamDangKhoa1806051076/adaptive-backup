import type { TrackMatrixOut, TrackNode } from "../api/types";
import { RING_STYLE, shortName } from "./trackMeta";

const ROWS = [
  { key: "core", label: "Cốt lõi", match: (n: TrackNode) => n.importance === "core" },
  { key: "important", label: "Quan trọng", match: (n: TrackNode) => n.importance === "important" },
  {
    key: "elective",
    label: "Bổ trợ",
    match: (n: TrackNode) => n.importance === "elective" || n.importance === "optional",
  },
] as const;

const COLS = [
  {
    key: "ready",
    label: "Học ngay",
    match: (n: TrackNode) => n.readiness === "ready" || n.readiness === "in_progress",
  },
  { key: "locked", label: "Chờ tiên quyết", match: (n: TrackNode) => n.readiness === "locked" },
  { key: "completed", label: "Đã vững", match: (n: TrackNode) => n.readiness === "completed" },
] as const;

/** Ma trận 2 trục: mức quan trọng trong mục tiêu × mức sẵn sàng của người học. */
export function PriorityMatrixGrid({
  matrix,
  selectedId,
  onSelect,
}: {
  matrix: TrackMatrixOut;
  selectedId: number | null;
  onSelect: (courseId: number) => void;
}) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[520px] table-fixed border-separate border-spacing-2 text-[13px]">
        <thead>
          <tr>
            <th className="w-[96px]" />
            {COLS.map((c) => (
              <th key={c.key} className="px-2 pb-1 text-left text-[12px] font-medium text-muted">
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ROWS.map((r) => (
            <tr key={r.key}>
              <th className="rounded-[14px] bg-page px-3 text-left align-middle text-[12px] font-medium text-ink-2">
                {r.label}
              </th>
              {COLS.map((c) => {
                const cell = matrix.nodes.filter((n) => r.match(n) && c.match(n));
                return (
                  <td
                    key={c.key}
                    className="h-[92px] rounded-[14px] border border-line bg-white p-2 align-top"
                  >
                    <div className="flex flex-wrap gap-1.5">
                      {cell.map((n) => (
                        <button
                          key={n.course_id}
                          type="button"
                          onClick={() => onSelect(n.course_id)}
                          aria-pressed={n.course_id === selectedId}
                          className={`rounded-[10px] border px-2.5 py-1.5 text-left transition ${
                            RING_STYLE[n.ring].chip
                          } ${n.course_id === selectedId ? "ring-2 ring-brand/40" : ""}`}
                        >
                          <span className="block text-[12px] font-semibold">{n.subject_code}</span>
                          <span className="block max-w-[150px] truncate text-[11px]">
                            {shortName(n)}
                          </span>
                        </button>
                      ))}
                    </div>
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
