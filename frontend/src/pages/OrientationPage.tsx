import { useCallback, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import {
  useMarkBackground,
  useRefreshTrackAdvice,
  useSetActiveTrack,
  useTrackAdvice,
  useTrackMatrix,
  useTracks,
} from "../api/track";
import type { TrackAdviceOut, TrackListItem, TrackMatrixOut, TrackNode, TrackRing } from "../api/types";
import {
  IconArrowRight,
  IconCheck,
  IconLock,
  IconMessage,
  IconRefresh,
  Sparkle,
} from "../components/Icons";
import { ProximityMap, RingLegend } from "../components/ProximityMap";
import { TrackAdvisorChat, type ChatPromptRequest } from "../components/TrackAdvisorChat";
import {
  IMPORTANCE_LABEL,
  READINESS_LABEL,
  RING_LABEL,
  RING_STYLE,
  percent,
  shortName,
} from "../components/trackMeta";

const CHIP_LABEL: Record<string, string> = {
  cnpm: "CNPM",
  httt: "HTTT",
  mang: "Mạng máy tính",
  an_ninh_mang: "An ninh mạng",
  backend: "Backend Dev",
  frontend: "Frontend Dev",
};

const BAR_COLOR: Record<TrackRing, string> = {
  completed: "bg-ok",
  near: "bg-brand",
  mid: "bg-sky",
  far: "bg-faint",
};

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

/* ---------------- Hộp chọn Liquid Glass hình viên thuốc con nhọng (iOS) ---------------- */

function LiquidTrackDock({
  tracks,
  viewing,
  active,
  onPick,
}: {
  tracks: TrackListItem[];
  viewing: string | undefined;
  active: string | null;
  onPick: (code: string) => void;
}) {
  const dockRef = useRef<HTMLDivElement>(null);
  const btnRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [thumb, setThumb] = useState<{
    left: number;
    top: number;
    width: number;
    height: number;
  } | null>(null);

  const majors = tracks.filter((t) => t.kind === "major");
  const careers = tracks.filter((t) => t.kind === "career");

  const measure = useCallback(() => {
    const el = viewing ? btnRefs.current[viewing] : null;
    if (!el) {
      setThumb(null);
      return;
    }
    setThumb({
      left: el.offsetLeft,
      top: el.offsetTop,
      width: el.offsetWidth,
      height: el.offsetHeight,
    });
  }, [viewing]);

  useLayoutEffect(() => {
    measure();
    const dock = dockRef.current;
    if (!dock || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(dock);
    return () => ro.disconnect();
  }, [measure, tracks]);

  const renderGroup = (label: string, items: TrackListItem[]) => (
    <div className="flex flex-wrap items-center gap-1">
      <span className="px-2.5 text-[10px] font-semibold tracking-[0.06em] uppercase text-muted/85">
        {label}
      </span>
      {items.map((t) => {
        const on = t.code === viewing;
        return (
          <button
            key={t.code}
            ref={(node) => {
              btnRefs.current[t.code] = node;
            }}
            type="button"
            onClick={() => onPick(t.code)}
            aria-pressed={on}
            title={t.title}
            className={`relative z-10 inline-flex h-[38px] items-center gap-1.5 rounded-full px-4 text-[13px] transition-colors duration-100 ${
              on
                ? "font-semibold text-white"
                : "font-medium text-ink-2 hover:bg-white/65 hover:text-ink"
            }`}
          >
            <span>{CHIP_LABEL[t.code] ?? t.title}</span>
            {t.code === active && (
              <span
                className={`h-1.5 w-1.5 rounded-full ${on ? "bg-white/95" : "bg-brand"}`}
                aria-label="mục tiêu chính"
              />
            )}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="relative inline-flex max-w-full">
      {/* Hào quang pastel nhẹ phía sau giúp kính lỏng lộ rõ chiều sâu */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -inset-1 rounded-full bg-gradient-to-r from-[#dfd6ff]/60 via-[#ffffff]/30 to-[#d5effc]/60 blur-md"
      />
      <div
        ref={dockRef}
        role="group"
        aria-label="Chọn chuyên ngành hoặc vai trò nghề nghiệp"
        className="liquid-glass-dock relative flex flex-wrap items-center gap-x-2 gap-y-1.5 rounded-[28px] p-1.5 sm:rounded-full"
      >
        {/* Viên thuốc kính lỏng trượt mượt sang mục tiêu đang chọn */}
        {thumb && (
          <span
            aria-hidden="true"
            className="liquid-glass-thumb pointer-events-none absolute left-0 top-0 rounded-full"
            style={{
              width: `${thumb.width}px`,
              height: `${thumb.height}px`,
              transform: `translate3d(${thumb.left}px, ${thumb.top}px, 0)`,
              transition:
                "transform 220ms cubic-bezier(0.22, 1, 0.36, 1), width 220ms cubic-bezier(0.22, 1, 0.36, 1)",
            }}
          />
        )}
        {renderGroup("Chuyên ngành", majors)}
        <span
          aria-hidden="true"
          className="mx-1 hidden h-6 w-px bg-gradient-to-b from-transparent via-brand/25 to-transparent md:inline-block"
        />
        {renderGroup("Nghề nghiệp", careers)}
      </div>
    </div>
  );
}

function PreviewBanner({
  matrix,
  activeTitle,
  busy,
  onAdopt,
  onBack,
}: {
  matrix: TrackMatrixOut;
  activeTitle: string | null;
  busy: boolean;
  onAdopt: () => void;
  onBack: () => void;
}) {
  return (
    <div className="liquid-glass-banner flex flex-wrap items-center justify-between gap-3 rounded-[20px] px-5 py-3 text-[13px] text-brand-ink">
      <p>
        {activeTitle
          ? `Bạn đang xem thử lộ trình ${matrix.track.title} — tiến độ cũ vẫn được giữ nguyên.`
          : `Bạn đang xem lộ trình ${matrix.track.title}. Chọn làm mục tiêu chính để hệ thống bám theo.`}
      </p>
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onAdopt}
          disabled={busy}
          className="h-[34px] rounded-full bg-brand px-4 font-medium text-white transition hover:bg-brand-deep disabled:opacity-60"
        >
          Đặt làm mục tiêu chính
        </button>
        {activeTitle && (
          <button
            type="button"
            onClick={onBack}
            className="h-[34px] rounded-full bg-white/90 px-4 text-ink transition hover:bg-white"
          >
            Quay lại {activeTitle}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- Panel Chi tiết Môn học (bố cục gọn & rõ phân cấp) ---------------- */

function CourseDetail({
  node,
  matrix,
  onSelect,
  onAskAi,
}: {
  node: TrackNode;
  matrix: TrackMatrixOut;
  onSelect: (courseId: number) => void;
  onAskAi: (question: string) => void;
}) {
  const mark = useMarkBackground();
  const done = new Set(matrix.nodes.filter((n) => n.ring === "completed").map((n) => n.course_id));
  const prereqs = matrix.edges
    .filter((e) => e.to_course_id === node.course_id)
    .map((e) => matrix.nodes.find((n) => n.course_id === e.from_course_id))
    .filter((n): n is TrackNode => Boolean(n));
  const firstMissing = node.missing_prerequisites[0];
  const style = RING_STYLE[node.ring];
  const masteryPct = Math.round(node.mastery_ratio * 100);

  return (
    <Panel className="flex h-full flex-col px-5 py-5 sm:px-6">
      {/* 1. Đầu thẻ: Mã môn, nhãn phân loại và tiêu đề */}
      <div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className={`rounded-full border px-3 py-0.5 text-[12px] font-semibold ${style.chip}`}>
              {node.subject_code}
            </span>
            <span className="rounded-full bg-page px-2.5 py-0.5 text-[12px] font-medium text-ink-2">
              {IMPORTANCE_LABEL[node.importance]}
            </span>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full bg-page px-2.5 py-0.5 text-[11px] font-medium text-muted">
            {node.readiness === "locked" && <IconLock size={12} />}
            {READINESS_LABEL[node.readiness]}
          </span>
        </div>

        <h2 className="mt-3 text-[20px] font-semibold leading-snug text-ink">{shortName(node)}</h2>
        <p className="mt-0.5 text-[12px] text-muted">{RING_LABEL[node.ring]}</p>
      </div>

      {/* 2. Thanh tiến độ trực quan */}
      <div className="mt-4 rounded-[16px] bg-page px-4 py-3">
        <div className="flex items-baseline justify-between gap-2 text-[12px]">
          <span className="font-medium text-ink-2">
            Mức nắm vững <strong className="text-[14px] text-ink">{masteryPct}%</strong>
          </span>
          <span className="text-muted">
            Đã xong {node.completed_lessons}/{node.total_lessons} bài học
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white">
          <div
            className={`h-full rounded-full transition-all duration-300 ${BAR_COLOR[node.ring]}`}
            style={{ width: `${Math.max(masteryPct, node.mastery_ratio > 0 ? 6 : 0)}%` }}
          />
        </div>
      </div>

      {/* 3. Vai trò trong ngành & Chỉ số Vector */}
      <div className="mt-4 space-y-3">
        <div className="rounded-[16px] border border-line/80 bg-white px-4 py-3">
          <p className="eyebrow text-faint">Vai trò trong {matrix.track.title}</p>
          <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{node.reason}</p>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <div className="rounded-[14px] bg-page/75 px-3.5 py-2.5">
            <p className="text-[11px] text-muted">Tương đồng vector</p>
            <p className="mt-0.5 text-[16px] font-semibold text-ink">
              {percent(node.vector_similarity)}
            </p>
          </div>
          <div className="rounded-[14px] bg-page/75 px-3.5 py-2.5">
            <p className="text-[11px] text-muted">Quan trọng hiệu dụng</p>
            <p className="mt-0.5 text-[16px] font-semibold text-ink">
              {percent(node.effective_importance)}
            </p>
          </div>
        </div>

        <details className="rounded-[14px] border border-line px-3.5 py-2.5 text-[12px] text-muted">
          <summary className="cursor-pointer select-none font-medium text-ink-2">
            Chi tiết cách tính vị trí Gần – Xa
          </summary>
          <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <dt>Trọng số mục tiêu</dt>
              <dd className="font-medium text-ink">{percent(node.weight)}</dd>
            </div>
            <div className="flex items-center justify-between gap-2">
              <dt>Khoảng cách tâm</dt>
              <dd className="font-medium text-ink">{node.distance.toFixed(2)}</dd>
            </div>
            <div className="col-span-2 flex items-center justify-between gap-2 border-t border-line pt-1.5">
              <dt>Tầng tiên quyết còn thiếu</dt>
              <dd className="font-medium text-ink">
                {node.prereq_depth === 0 ? "0 (đủ tiên quyết)" : `${node.prereq_depth} tầng`}
              </dd>
            </div>
          </dl>
        </details>
      </div>

      {/* 4. Liên kết tiên quyết (2 cột gọn) */}
      <div className="mt-4 grid grid-cols-2 gap-3 rounded-[16px] bg-page/60 p-3.5">
        <div>
          <p className="eyebrow text-faint">Cần học trước</p>
          {prereqs.length === 0 ? (
            <p className="mt-1.5 text-[12px] text-muted">Không có, mở ngay.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {prereqs.map((p) => (
                <button
                  key={p.course_id}
                  type="button"
                  onClick={() => onSelect(p.course_id)}
                  className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium transition hover:opacity-80 ${
                    done.has(p.course_id) ? "bg-[#E8F4EF] text-ok" : "bg-[#FCF1EB] text-warn"
                  }`}
                >
                  {p.subject_code} {done.has(p.course_id) ? "✓" : "• thiếu"}
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="border-l border-line pl-3">
          <p className="eyebrow text-faint">Mở khóa cho</p>
          {node.unlocks.length === 0 ? (
            <p className="mt-1.5 text-[12px] text-muted">Môn đích cuối nhánh.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {node.unlocks.map((u) => (
                <button
                  key={u.course_id}
                  type="button"
                  onClick={() => onSelect(u.course_id)}
                  className="rounded-full bg-white px-2.5 py-1 text-[11.5px] font-medium text-ink-2 transition hover:bg-brand-soft hover:text-brand-ink"
                >
                  {u.subject_code} →
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {node.readiness === "locked" && firstMissing && (
        <div className="mt-3 rounded-[14px] bg-[#FCF1EB] px-3.5 py-2.5 text-[12.5px] text-warn">
          <p>
            Nên hoàn thành{" "}
            <strong>{node.missing_prerequisites.map((m) => m.subject_code).join(", ")}</strong> trước
            để không hổng nền tảng.
          </p>
          <button
            type="button"
            onClick={() => onSelect(firstMissing.course_id)}
            className="mt-1.5 inline-flex items-center gap-1 font-medium underline-offset-2 hover:underline"
          >
            Đi tới {firstMissing.subject_code} <IconArrowRight size={13} />
          </button>
        </div>
      )}

      {/* 5. Thanh hành động gọn, không gãy dòng lẻ */}
      <div className="mt-auto pt-5 space-y-2">
        <div className="flex items-center gap-2">
          <Link
            to={`/thu-vien?khoa=${node.course_id}`}
            className="inline-flex h-[42px] flex-1 items-center justify-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white transition hover:bg-black"
          >
            {node.readiness === "locked" ? "Xem thử nội dung" : "Vào học môn này"}
            <IconArrowRight size={15} />
          </Link>
          <Link
            to={`/lo-trinh?khoa=${node.course_id}`}
            className="inline-flex h-[42px] items-center justify-center rounded-full bg-page px-4 text-[13px] font-medium text-ink transition hover:bg-brand-soft hover:text-brand-ink"
          >
            Lộ trình tuần
          </Link>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={mark.isPending || (node.ring === "completed" && !node.is_background_known)}
            onClick={() => {
              onSelect(node.course_id);
              mark.mutate({ courseId: node.course_id, known: !node.is_background_known });
            }}
            title={
              node.ring === "completed" && !node.is_background_known
                ? "Môn đã vững nhờ kết quả học thật"
                : undefined
            }
            className={`inline-flex h-[38px] flex-1 items-center justify-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium transition disabled:opacity-60 ${
              node.is_background_known
                ? "bg-[#E8F4EF] text-ok hover:bg-[#d9eee6]"
                : "border border-line bg-white text-ink-2 hover:bg-page"
            }`}
          >
            {node.is_background_known && <IconCheck size={14} />}
            {node.is_background_known ? "Đã đánh dấu nắm nền tảng" : "Đánh dấu đã nắm nền tảng"}
          </button>
          <button
            type="button"
            onClick={() =>
              onAskAi(
                `Hãy giải thích chi tiết về môn ${node.subject_code} (${shortName(node)}) trong hướng ${matrix.track.title} và cách học hiệu quả.`
              )
            }
            className="inline-flex h-[38px] items-center gap-1.5 rounded-full border border-brand/30 bg-brand-soft/70 px-3.5 text-[12.5px] font-medium text-brand-ink transition hover:bg-brand-soft"
          >
            <IconMessage size={13} />
            Hỏi AI
          </button>
        </div>

        {mark.error && (
          <p className="text-[12px] text-warn">
            {extractApiErrorMessage(mark.error, "Không lưu được.")}
          </p>
        )}
      </div>
    </Panel>
  );
}

/* ---------------- Cố vấn & Phân tích lộ trình (nối sang Chatbot AI bên cạnh) ---------------- */

function AdvisorPanel({
  trackCode,
  trackTitle,
  advice,
  isPending,
  onSelect,
  onAskAi,
}: {
  trackCode: string | undefined;
  trackTitle: string;
  advice: TrackAdviceOut | undefined;
  isPending: boolean;
  onSelect: (courseId: number) => void;
  onAskAi: (question: string) => void;
}) {
  const refresh = useRefreshTrackAdvice(trackCode);
  const busy = refresh.isPending || Boolean(advice?.ai_pending);
  return (
    <Panel className="flex h-full flex-col px-5 py-5 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-[16px] font-semibold text-ink">Cố vấn &amp; Phân tích lộ trình</h2>
            {advice && (
              <span
                className={`inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                  advice.source === "ai" ? "bg-brand-soft text-brand-ink" : "bg-page text-muted"
                }`}
              >
                {advice.source === "ai" ? `AI ${advice.model ?? ""}`.trim() : "Tổng hợp nhanh"}
              </span>
            )}
          </div>
          <p className="mt-0.5 text-[12px] text-muted">
            Nhận định từ dữ liệu thật · bấm nút hỏi để trao đổi tiếp bên khung chat
          </p>
        </div>
        <button
          type="button"
          onClick={() => refresh.mutate()}
          disabled={busy || !advice}
          className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/50"
        >
          <IconRefresh size={14} className={busy ? "animate-spin" : undefined} />
          {busy ? "AI đang phân tích…" : "Phân tích sâu bằng AI"}
        </button>
      </div>

      {isPending && !advice && <div className="mt-4 h-40 animate-pulse rounded-[16px] bg-page" />}
      {advice && (
        <div className="mt-4 flex flex-1 flex-col space-y-4 text-[13px] leading-relaxed">
          <div className="rounded-[16px] bg-brand-tint/70 px-4 py-3">
            <p className="text-[14.5px] font-medium text-ink">{advice.headline}</p>
          </div>

          {advice.focus_now.length > 0 && (
            <div>
              <p className="eyebrow text-faint">Tập trung ngay</p>
              <ul className="mt-2 space-y-2">
                {advice.focus_now.map((f) => (
                  <li
                    key={f.course_id}
                    className="rounded-[14px] border border-brand/20 bg-brand-soft/60 px-3.5 py-2.5"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => onSelect(f.course_id)}
                        className="text-left transition hover:opacity-80"
                      >
                        <span className="font-semibold text-brand-ink">{f.subject_code}</span>
                        <span className="text-ink-2"> — {f.why}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onAskAi(
                            `Vì sao mình nên ưu tiên học ${f.subject_code} trước và nên bắt đầu từ phần nào?`
                          )
                        }
                        className="shrink-0 rounded-full bg-white px-2.5 py-1 text-[11px] font-medium text-brand-ink transition hover:bg-brand hover:text-white"
                      >
                        Hỏi AI →
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          )}

          {advice.warnings.length > 0 && (
            <div>
              <p className="eyebrow text-faint">Cảnh báo cần chú ý</p>
              <ul className="mt-2 space-y-2">
                {advice.warnings.map((w) => (
                  <li
                    key={w}
                    className="flex items-start justify-between gap-2 rounded-[14px] bg-[#FCF1EB] px-3.5 py-2.5 text-warn"
                  >
                    <span>{w}</span>
                    <button
                      type="button"
                      onClick={() =>
                        onAskAi(`Từ cảnh báo "${w}", mình nên khắc phục cụ thể như thế nào?`)
                      }
                      className="shrink-0 rounded-full bg-white/90 px-2.5 py-1 text-[11px] font-medium text-warn transition hover:bg-white"
                    >
                      Hỏi cách sửa →
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <p className="eyebrow text-faint">Chưa cần vội</p>
            <p className="mt-1 text-muted">{advice.can_defer}</p>
          </div>

          {advice.ai_error && (
            <p className="text-[12px] text-warn">
              Lần phân tích AI gần nhất không dùng được, đang hiển thị bản tổng hợp nhanh.
            </p>
          )}

          <div className="mt-auto pt-2">
            <button
              type="button"
              onClick={() =>
                onAskAi(
                  `Dựa trên toàn bộ bản phân tích hướng ${trackTitle} bên trái, hãy gợi ý cho mình kế hoạch học cụ thể cho 2 tuần tới.`
                )
              }
              className="inline-flex h-[40px] w-full items-center justify-center gap-2 rounded-full border border-brand/30 bg-brand-soft/60 px-4 text-[13px] font-medium text-brand-ink transition hover:bg-brand-soft"
            >
              <Sparkle size={14} />
              Thảo luận tiếp bản phân tích này với Trợ lý AI
              <IconArrowRight size={14} />
            </button>
          </div>
        </div>
      )}
      {refresh.error && (
        <p className="mt-2 text-[12px] text-warn">
          {extractApiErrorMessage(refresh.error, "Không gửi được yêu cầu phân tích.")}
        </p>
      )}
    </Panel>
  );
}

/* ---------------- Trang Định hướng ---------------- */

export function OrientationPage() {
  const tracks = useTracks();
  // undefined: xem mục tiêu đang theo (hoặc mặc định); có giá trị: xem thử mục tiêu đó
  const [viewCode, setViewCode] = useState<string | undefined>(undefined);
  const [picked, setPicked] = useState<number | null>(null);
  const [chatPrompt, setChatPrompt] = useState<ChatPromptRequest | null>(null);
  const promptSeq = useRef(0);
  const chatSectionRef = useRef<HTMLDivElement>(null);

  const matrix = useTrackMatrix(viewCode);
  const advice = useTrackAdvice(viewCode);
  const setActive = useSetActiveTrack();

  const data = matrix.data;
  const active = tracks.data?.active_track_code ?? null;
  const activeTitle = tracks.data?.tracks.find((t) => t.code === active)?.title ?? null;
  // Môn đang chọn; mặc định là môn ưu tiên nhất của mục tiêu đang xem
  const selected = data?.nodes.find((n) => n.course_id === picked) ?? data?.nodes[0] ?? null;

  const pick = (code: string) => setViewCode(code === active ? undefined : code);
  const adopt = () => {
    if (!data) return;
    setActive.mutate(data.track.code, { onSuccess: () => setViewCode(undefined) });
  };
  const askAdvisorChat = (text: string) => {
    promptSeq.current += 1;
    setChatPrompt({ id: promptSeq.current, text });
    chatSectionRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  return (
    <div className="space-y-6">
      {/* Phần đầu trang + Viên thuốc Liquid Glass chọn Chuyên ngành / Nghề nghiệp */}
      <div className="space-y-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">
            Định hướng học tập
          </h1>
          <p className="mt-1 max-w-[740px] text-[13px] text-muted">
            Chọn chuyên ngành hoặc vai trò bạn hướng tới. Môn càng gần tâm càng nên học sớm; di
            chuột vào từng môn để xem đường mở khóa tiên quyết.
          </p>
        </div>

        {tracks.data && (
          <LiquidTrackDock
            tracks={tracks.data.tracks}
            viewing={data?.track.code}
            active={active}
            onPick={pick}
          />
        )}

        {data?.is_preview && (
          <PreviewBanner
            matrix={data}
            activeTitle={activeTitle}
            busy={setActive.isPending}
            onAdopt={adopt}
            onBack={() => setViewCode(undefined)}
          />
        )}
        {data && !data.has_selected_track && !data.is_preview && (
          <PreviewBanner
            matrix={data}
            activeTitle={null}
            busy={setActive.isPending}
            onAdopt={adopt}
            onBack={() => setViewCode(undefined)}
          />
        )}
      </div>

      {matrix.isPending && <div className="h-[540px] animate-pulse rounded-[22px] bg-white" />}
      {matrix.error && !data && (
        <Panel className="px-6 py-10 text-center text-[14px] text-muted">
          {extractApiErrorMessage(matrix.error, "Không tải được bản đồ định hướng.")}
        </Panel>
      )}

      {data && (
        <>
          {/* Hàng 1: Bản đồ Gần – Xa tương tác (trái) & Chi tiết môn học (phải) cân bằng chiều cao */}
          <div className="grid gap-6 xl:grid-cols-[minmax(0,1.45fr)_minmax(350px,1fr)] xl:items-stretch">
            <Panel className="flex min-w-0 flex-col px-5 py-5 sm:px-6">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-[17px] font-semibold text-ink">Bản đồ Gần – Xa</h2>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {data.summary.core_completed}/{data.summary.core_total} môn cốt lõi đã vững ·{" "}
                    {data.summary.completed_count}/{data.summary.total_courses} môn tổng
                  </p>
                </div>
                <RingLegend />
              </div>

              <div
                className={`my-auto pt-2 transition-opacity ${matrix.isFetching ? "opacity-70" : ""}`}
              >
                <div className="mx-auto max-w-[540px]">
                  <ProximityMap
                    matrix={data}
                    selectedId={selected?.course_id ?? null}
                    onSelect={setPicked}
                  />
                </div>
              </div>

              <p className="mt-1 text-center text-[12px] text-faint">
                Di chuột vào từng môn để làm sáng vòng &amp; mũi tên tiên quyết · bấm chọn để xem
                chi tiết
              </p>
            </Panel>

            <div className="min-w-0">
              {selected && (
                <CourseDetail
                  node={selected}
                  matrix={data}
                  onSelect={setPicked}
                  onAskAi={askAdvisorChat}
                />
              )}
            </div>
          </div>

          {/* Hàng 2: 1 bên Cố vấn & Phân tích · 1 bên Chatbot AI hỏi đáp tiếp nối trực tiếp */}
          <div
            ref={chatSectionRef}
            className="grid gap-6 xl:grid-cols-[minmax(0,0.92fr)_minmax(0,1.08fr)] xl:items-stretch"
          >
            <AdvisorPanel
              key={`advisor-${viewCode ?? active ?? "default"}`}
              trackCode={viewCode}
              trackTitle={data.track.title}
              advice={advice.data}
              isPending={advice.isPending}
              onSelect={setPicked}
              onAskAi={askAdvisorChat}
            />
            <TrackAdvisorChat
              key={`chat-${data.track.code}`}
              matrix={data}
              advice={advice.data}
              selected={selected}
              externalPrompt={chatPrompt}
            />
          </div>
        </>
      )}
    </div>
  );
}
