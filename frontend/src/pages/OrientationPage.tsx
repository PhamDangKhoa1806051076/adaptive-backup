import { useState, type ReactNode } from "react";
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
import type { TrackAdviceOut, TrackListItem, TrackMatrixOut, TrackNode } from "../api/types";
import { IconArrowRight, IconCheck, IconRefresh } from "../components/Icons";
import { PriorityMatrixGrid } from "../components/PriorityMatrixGrid";
import { ProximityMap, RingLegend } from "../components/ProximityMap";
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

function Panel({ className = "", children }: { className?: string; children: ReactNode }) {
  return <section className={`rounded-[22px] bg-white ${className}`}>{children}</section>;
}

/* ---------------- Chọn mục tiêu ---------------- */

function TrackChips({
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
  const groups = [
    { kind: "major", label: "Chuyên ngành CNTT" },
    { kind: "career", label: "Vai trò nghề nghiệp" },
  ] as const;
  return (
    <div className="flex flex-wrap gap-x-8 gap-y-3">
      {groups.map((g) => (
        <div key={g.kind}>
          <p className="eyebrow mb-2 text-faint">{g.label}</p>
          <div className="flex flex-wrap gap-2">
            {tracks
              .filter((t) => t.kind === g.kind)
              .map((t) => {
                const on = t.code === viewing;
                return (
                  <button
                    key={t.code}
                    type="button"
                    onClick={() => onPick(t.code)}
                    aria-pressed={on}
                    title={t.title}
                    className={`inline-flex h-[38px] items-center gap-1.5 rounded-full px-4 text-[13px] transition ${
                      on ? "bg-ink font-medium text-white" : "bg-white text-ink hover:bg-brand-soft"
                    }`}
                  >
                    {CHIP_LABEL[t.code] ?? t.title}
                    {t.code === active && (
                      <span
                        className={`h-1.5 w-1.5 rounded-full ${on ? "bg-white" : "bg-brand"}`}
                        aria-label="mục tiêu chính"
                      />
                    )}
                  </button>
                );
              })}
          </div>
        </div>
      ))}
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
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-[18px] border border-brand/30 bg-brand-soft px-5 py-3 text-[13px] text-brand-ink">
      <p>
        {activeTitle
          ? `Bạn đang xem thử lộ trình ${matrix.track.title} — tiến độ cũ vẫn được giữ nguyên.`
          : `Bạn đang xem lộ trình ${matrix.track.title}. Chọn làm mục tiêu chính để hệ thống bám theo.`}
      </p>
      <div className="flex gap-2">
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
            className="h-[34px] rounded-full bg-white px-4 text-ink transition hover:bg-page"
          >
            Quay lại {activeTitle}
          </button>
        )}
      </div>
    </div>
  );
}

/* ---------------- Chi tiết môn ---------------- */

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-[14px] bg-page px-3 py-2">
      <p className="text-[11px] text-muted">{label}</p>
      <p className="mt-0.5 text-[15px] font-semibold text-ink">{value}</p>
    </div>
  );
}

function CourseDetail({
  node,
  matrix,
  onSelect,
}: {
  node: TrackNode;
  matrix: TrackMatrixOut;
  onSelect: (courseId: number) => void;
}) {
  const mark = useMarkBackground();
  const done = new Set(matrix.nodes.filter((n) => n.ring === "completed").map((n) => n.course_id));
  const prereqs = matrix.edges
    .filter((e) => e.to_course_id === node.course_id)
    .map((e) => matrix.nodes.find((n) => n.course_id === e.from_course_id))
    .filter((n): n is TrackNode => Boolean(n));
  const firstMissing = node.missing_prerequisites[0];
  const style = RING_STYLE[node.ring];

  return (
    <Panel className="px-5 py-5">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full border px-3 py-1 text-[12px] font-semibold ${style.chip}`}>
          {node.subject_code}
        </span>
        <span className="rounded-full bg-page px-3 py-1 text-[12px] text-ink-2">
          {IMPORTANCE_LABEL[node.importance]}
        </span>
        <span className="rounded-full bg-page px-3 py-1 text-[12px] text-muted">
          {RING_LABEL[node.ring]}
        </span>
      </div>
      <h2 className="mt-3 text-[18px] font-medium leading-snug text-ink">{shortName(node)}</h2>
      <p className="mt-1 text-[12px] text-muted">{READINESS_LABEL[node.readiness]}</p>

      <div className="mt-4 grid grid-cols-3 gap-2">
        <Stat label="Tương đồng vector" value={percent(node.vector_similarity)} />
        <Stat label="Nắm vững" value={percent(node.mastery_ratio)} />
        <Stat label="Bài đã xong" value={`${node.completed_lessons}/${node.total_lessons}`} />
      </div>

      <details className="mt-3 rounded-[14px] border border-line px-3.5 py-2.5 text-[12px] text-muted">
        <summary className="cursor-pointer select-none font-medium text-ink-2">
          Cách tính vị trí Gần – Xa
        </summary>
        <dl className="mt-2.5 grid grid-cols-2 gap-x-4 gap-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <dt>Trọng số mục tiêu</dt>
            <dd className="font-medium text-ink">{percent(node.weight)}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Tương đồng vector</dt>
            <dd className="font-medium text-ink">{percent(node.vector_similarity)}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Quan trọng hiệu dụng</dt>
            <dd className="font-medium text-ink">{percent(node.effective_importance)}</dd>
          </div>
          <div className="flex items-center justify-between gap-2">
            <dt>Khoảng cách tới tâm</dt>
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

      <p className="eyebrow mt-5 text-faint">Lý do trong ngành</p>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-2">{node.reason}</p>

      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-1 2xl:grid-cols-2">
        <div>
          <p className="eyebrow text-faint">Môn tiên quyết</p>
          {prereqs.length === 0 ? (
            <p className="mt-1 text-[13px] text-muted">Không có, học được ngay.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {prereqs.map((p) => (
                <button
                  key={p.course_id}
                  type="button"
                  onClick={() => onSelect(p.course_id)}
                  className={`rounded-full px-3 py-1 text-[12px] font-medium transition hover:opacity-80 ${
                    done.has(p.course_id) ? "bg-[#E8F4EF] text-ok" : "bg-[#FCF1EB] text-warn"
                  }`}
                >
                  {p.subject_code} {done.has(p.course_id) ? "· đã đạt" : "· còn thiếu"}
                </button>
              ))}
            </div>
          )}
        </div>
        <div>
          <p className="eyebrow text-faint">Mở khóa cho</p>
          {node.unlocks.length === 0 ? (
            <p className="mt-1 text-[13px] text-muted">Không có môn nào phụ thuộc.</p>
          ) : (
            <div className="mt-1.5 flex flex-wrap gap-1.5">
              {node.unlocks.map((u) => (
                <button
                  key={u.course_id}
                  type="button"
                  onClick={() => onSelect(u.course_id)}
                  className="rounded-full bg-page px-3 py-1 text-[12px] font-medium text-ink-2 transition hover:bg-brand-soft"
                >
                  {u.subject_code}
                </button>
              ))}
            </div>
          )}
        </div>
      </div>

      {node.readiness === "locked" && firstMissing && (
        <div className="mt-4 rounded-[16px] bg-[#FCF1EB] px-4 py-3 text-[13px] text-warn">
          <p>
            Bạn nên nắm{" "}
            <strong>
              {node.missing_prerequisites.map((m) => m.subject_code).join(", ")}
            </strong>{" "}
            trước khi học môn này. Vẫn có thể xem thử nội dung hoặc đánh dấu nếu đã biết nền tảng.
          </p>
          <button
            type="button"
            onClick={() => onSelect(firstMissing.course_id)}
            className="mt-2 inline-flex items-center gap-1.5 font-medium underline-offset-2 hover:underline"
          >
            Chuyển sang {firstMissing.subject_code} <IconArrowRight size={14} />
          </button>
        </div>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <Link
          to={`/thu-vien?khoa=${node.course_id}`}
          className="inline-flex h-[40px] items-center gap-2 rounded-full bg-ink px-4 text-[13px] font-medium text-white transition hover:bg-black"
        >
          {node.readiness === "locked" ? "Xem thử nội dung" : "Vào học môn này"}
          <IconArrowRight size={15} />
        </Link>
        <Link
          to={`/lo-trinh?khoa=${node.course_id}`}
          className="inline-flex h-[40px] items-center rounded-full bg-page px-4 text-[13px] text-ink transition hover:bg-brand-soft"
        >
          Lộ trình tuần
        </Link>
        <button
          type="button"
          disabled={mark.isPending || (node.ring === "completed" && !node.is_background_known)}
          onClick={() => {
            onSelect(node.course_id); // giữ môn đang xem khi nó đổi vòng
            mark.mutate({ courseId: node.course_id, known: !node.is_background_known });
          }}
          title={
            node.ring === "completed" && !node.is_background_known
              ? "Môn đã vững nhờ kết quả học thật"
              : undefined
          }
          className={`inline-flex h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] transition disabled:opacity-60 ${
            node.is_background_known
              ? "bg-[#E8F4EF] text-ok hover:bg-[#d9eee6]"
              : "border border-line bg-white text-ink hover:bg-page"
          }`}
        >
          {node.is_background_known && <IconCheck size={15} />}
          {node.is_background_known ? "Đã nắm nền tảng" : "Đánh dấu đã nắm nền tảng"}
        </button>
      </div>
      {mark.error && (
        <p className="mt-2 text-[12px] text-warn">
          {extractApiErrorMessage(mark.error, "Không lưu được.")}
        </p>
      )}
    </Panel>
  );
}

/* ---------------- Cố vấn ---------------- */

function AdvisorPanel({
  trackCode,
  advice,
  isPending,
  onSelect,
}: {
  trackCode: string | undefined;
  advice: TrackAdviceOut | undefined;
  isPending: boolean;
  onSelect: (courseId: number) => void;
}) {
  const refresh = useRefreshTrackAdvice(trackCode);
  const busy = refresh.isPending || Boolean(advice?.ai_pending);
  return (
    <Panel className="px-5 py-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="eyebrow text-faint">Cố vấn lộ trình ngành</p>
          {advice && (
            <span
              className={`mt-1.5 inline-block rounded-full px-2.5 py-0.5 text-[11px] font-medium ${
                advice.source === "ai" ? "bg-brand-soft text-brand-ink" : "bg-page text-muted"
              }`}
            >
              {advice.source === "ai" ? `AI ${advice.model ?? ""}`.trim() : "Tổng hợp nhanh"}
            </span>
          )}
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

      {isPending && !advice && <div className="mt-4 h-28 animate-pulse rounded-[14px] bg-page" />}
      {advice && (
        <div className="mt-4 space-y-4 text-[13px] leading-relaxed">
          <p className="text-[15px] font-medium text-ink">{advice.headline}</p>
          {advice.focus_now.length > 0 && (
            <div>
              <p className="eyebrow text-faint">Tập trung ngay</p>
              <ul className="mt-1.5 space-y-2">
                {advice.focus_now.map((f) => (
                  <li key={f.course_id}>
                    <button
                      type="button"
                      onClick={() => onSelect(f.course_id)}
                      className="w-full rounded-[14px] bg-brand-soft px-3 py-2 text-left transition hover:bg-brand-tint"
                    >
                      <span className="font-semibold text-brand-ink">{f.subject_code}</span>
                      <span className="text-ink-2"> — {f.why}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
          {advice.warnings.length > 0 && (
            <div>
              <p className="eyebrow text-faint">Cảnh báo</p>
              <ul className="mt-1.5 space-y-1.5">
                {advice.warnings.map((w) => (
                  <li key={w} className="rounded-[14px] bg-[#FCF1EB] px-3 py-2 text-warn">
                    {w}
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

/* ---------------- Trang ---------------- */

export function OrientationPage() {
  const tracks = useTracks();
  // undefined: xem mục tiêu đang theo (hoặc mặc định); có giá trị: xem thử mục tiêu đó
  const [viewCode, setViewCode] = useState<string | undefined>(undefined);
  const [mode, setMode] = useState<"map" | "grid">("map");
  const [picked, setPicked] = useState<number | null>(null);
  const matrix = useTrackMatrix(viewCode);
  const advice = useTrackAdvice(viewCode);
  const setActive = useSetActiveTrack();

  const data = matrix.data;
  const active = tracks.data?.active_track_code ?? null;
  const activeTitle = tracks.data?.tracks.find((t) => t.code === active)?.title ?? null;
  // Môn đang chọn; mặc định là môn ưu tiên nhất của mục tiêu đang xem
  const selected =
    data?.nodes.find((n) => n.course_id === picked) ?? data?.nodes[0] ?? null;

  const pick = (code: string) => setViewCode(code === active ? undefined : code);
  const adopt = () => {
    if (!data) return;
    setActive.mutate(data.track.code, { onSuccess: () => setViewCode(undefined) });
  };

  return (
    <div className="space-y-6">
      <div className="space-y-4">
        <div>
          <h1 className="text-[24px] font-medium text-ink">Định hướng học tập</h1>
          <p className="mt-1 max-w-[720px] text-[13px] text-muted">
            Chọn chuyên ngành hoặc vai trò bạn hướng tới. Môn càng gần tâm càng nên học sớm; mũi tên
            cho biết môn nào phải vững trước để mở khóa môn sau.
          </p>
        </div>
        {tracks.data && (
          <TrackChips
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

      {matrix.isPending && <div className="h-[520px] animate-pulse rounded-[22px] bg-white" />}
      {matrix.error && !data && (
        <Panel className="px-6 py-10 text-center text-[14px] text-muted">
          {extractApiErrorMessage(matrix.error, "Không tải được bản đồ định hướng.")}
        </Panel>
      )}

      {data && (
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.85fr)_minmax(340px,1fr)]">
          <Panel className="min-w-0 px-4 py-5 sm:px-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex rounded-full bg-page p-1" role="tablist">
                {(
                  [
                    ["map", "Bản đồ Gần – Xa"],
                    ["grid", "Ma trận 2 trục"],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={mode === key}
                    onClick={() => setMode(key)}
                    className={`h-[32px] rounded-full px-4 text-[13px] transition ${
                      mode === key ? "bg-white font-medium text-ink shadow-sm" : "text-muted"
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[12px] text-muted">
                {data.summary.core_completed}/{data.summary.core_total} môn cốt lõi đã vững ·{" "}
                {data.summary.completed_count}/{data.summary.total_courses} môn tổng
              </p>
            </div>
            <div className="mt-3">
              <RingLegend />
            </div>
            <div className={`mt-4 ${matrix.isFetching ? "opacity-70" : ""} transition-opacity`}>
              {mode === "map" ? (
                <div className="mx-auto max-w-[600px]">
                  <ProximityMap
                    matrix={data}
                    selectedId={selected?.course_id ?? null}
                    onSelect={setPicked}
                  />
                </div>
              ) : (
                <PriorityMatrixGrid
                  matrix={data}
                  selectedId={selected?.course_id ?? null}
                  onSelect={setPicked}
                />
              )}
            </div>
          </Panel>

          <div className="min-w-0 space-y-6">
            {selected && <CourseDetail node={selected} matrix={data} onSelect={setPicked} />}
            <AdvisorPanel
              key={viewCode ?? active ?? "default"}
              trackCode={viewCode}
              advice={advice.data}
              isPending={advice.isPending}
              onSelect={setPicked}
            />
          </div>
        </div>
      )}
    </div>
  );
}
