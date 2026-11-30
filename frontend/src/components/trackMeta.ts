import type { TrackImportance, TrackNode, TrackReadiness, TrackRing } from "../api/types";

export const IMPORTANCE_LABEL: Record<TrackImportance, string> = {
  core: "Cốt lõi",
  important: "Quan trọng",
  elective: "Bổ trợ",
  optional: "Không bắt buộc",
};

export const RING_LABEL: Record<TrackRing, string> = {
  completed: "Đã vững",
  near: "Vòng 1 · Học ngay",
  mid: "Vòng 2 · Học tiếp theo",
  far: "Vòng 3 · Bổ trợ",
};

export const READINESS_LABEL: Record<TrackReadiness, string> = {
  ready: "Sẵn sàng học",
  in_progress: "Đang học",
  locked: "Chờ tiên quyết",
  completed: "Đã vững",
};

/** Màu theo vòng (docs/tracks_spec.md mục 5.1). fill/stroke/text dùng cho SVG, chip cho HTML. */
export const RING_STYLE: Record<
  TrackRing,
  { fill: string; stroke: string; text: string; dashed: boolean; chip: string }
> = {
  completed: {
    fill: "#E8F4EF",
    stroke: "#27836b",
    text: "#27836b",
    dashed: false,
    chip: "bg-[#E8F4EF] text-ok border-ok",
  },
  near: {
    fill: "#f1edff",
    stroke: "#7561e7",
    text: "#5b47d6",
    dashed: false,
    chip: "bg-brand-soft text-brand-ink border-brand",
  },
  mid: {
    fill: "#eaf5fa",
    stroke: "#3f8fb4",
    text: "#2f6f8d",
    dashed: true,
    chip: "bg-sky-soft text-sky border-sky border-dashed",
  },
  far: {
    fill: "#f7f6fb",
    stroke: "#e7e4ef",
    text: "#6f6c7c",
    dashed: false,
    chip: "bg-page text-muted border-line",
  },
};

/** Tên gọn của môn: bỏ tiền tố "MÃ · ", cắt phụ đề sau dấu ':'. */
export function shortName(node: Pick<TrackNode, "title" | "subject_code">): string {
  let name = node.title;
  const prefix = `${node.subject_code} · `;
  if (name.toUpperCase().startsWith(prefix.toUpperCase())) name = name.slice(prefix.length);
  return name.split(":")[0].trim();
}

export function percent(x: number): string {
  return `${Math.round(x * 100)}%`;
}
