import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { getAnalyticsSummary } from "../api/goals";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type { PracticeSessionCreateIn, PracticeSessionStartOut } from "../api/types";
import { Alert } from "../components/ui/Alert";
import { ArrowRight, Check, Icon, LevelIcon, monoLink, primaryBtn } from "../components/ui/concept";
import { LEVEL_LABELS, MODE_LABELS, dayKey, isTestMode } from "../lib/course";
import { useCourse, useCourseId } from "../lib/useCourse";

const SIZES = [10, 20] as const;
const CUSTOM_SIZES = [5, 10, 15, 20, 30] as const;

function shortDateTime(iso: string): string {
  const [, m, d] = dayKey(new Date(iso)).split("-");
  const t = new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(iso));
  return `${d}/${m} · ${t}`;
}

function ModeCard({
  icon,
  title,
  desc,
  children,
  action,
}: {
  icon: ReactNode;
  title: string;
  desc: string;
  children?: ReactNode;
  action: ReactNode;
}) {
  return (
    <section className="panel flex flex-col gap-3 p-6">
      <div className="grid h-11 w-11 place-items-center rounded-xl bg-accent-soft text-accent">{icon}</div>
      <h3 className="font-serif text-[1.3rem] leading-tight font-medium">{title}</h3>
      <p className="text-[14px] text-ink-2">{desc}</p>
      {children}
      <div className="mt-auto pt-2">{action}</div>
    </section>
  );
}

/** Tab Luyện tập của khóa: các kiểu luyện trải trên nhiều bài và lịch sử. */
export function CoursePractice() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { subject, sid, chapters, failedError, pending } = useCourse(useCourseId());
  const [mixSize, setMixSize] = useState<(typeof SIZES)[number]>(10);
  const [selectedSkills, setSelectedSkills] = useState<number[]>([]);
  const [customSize, setCustomSize] = useState<(typeof CUSTOM_SIZES)[number]>(10);
  const sessionsParams = { subject_id: sid, limit: 100 };
  const sessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions(sessionsParams),
    queryFn: () => listSessions(sessionsParams),
    enabled: subject !== null,
  });
  const summaryQuery = useQuery({
    queryKey: queryKeys.analytics(sid),
    queryFn: () => getAnalyticsSummary(sid),
    enabled: subject !== null && sid > 0,
  });
  const startMutation = useMutation<PracticeSessionStartOut, unknown, PracticeSessionCreateIn>({
    mutationFn: startSession,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.practiceSessionsRoot });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendationsRoot });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });

  if (failedError || (sessionsQuery.isError && !sessionsQuery.data)) {
    return (
      <Alert variant="error" title="Không tải được dữ liệu luyện tập">
        {extractApiErrorMessage(failedError ?? sessionsQuery.error, "Vui lòng thử lại sau.")}
      </Alert>
    );
  }
  if (pending || !subject || sessionsQuery.isPending) {
    return (
      <div className="py-16 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }

  const all = chapters.flatMap((c) => c.skills);
  const weak = all
    .filter((s) => s.attempts > 0 && s.level < 3)
    .sort((a, b) => a.pMastery - b.pMastery)
    .slice(0, 3);
  const sessions = (sessionsQuery.data ?? []).filter((s) => !isTestMode(s.mode));
  const open = sessions.find((s) => s.finished_at === null) ?? null;
  const history = sessions.filter((s) => s.finished_at !== null).slice(0, 15);
  const busy = startMutation.isPending;
  const shortAdaptive = Boolean(summaryQuery.data?.flags.short_sessions);
  const adaptiveSize = shortAdaptive ? 5 : 10;
  const start = (payload: Omit<PracticeSessionCreateIn, "subject_id">) => {
    if (!busy) startMutation.mutate({ subject_id: sid, ...payload });
  };
  const toggleSkill = (skillId: number) => {
    setSelectedSkills((prev) =>
      prev.includes(skillId) ? prev.filter((id) => id !== skillId) : [...prev, skillId]
    );
  };

  return (
    <div>
      {open ? (
        <Link
          to={`/practice/sessions/${open.id}`}
          className="mb-6 flex items-center gap-4 rounded-2xl border border-gold-bright/50 bg-gold-soft px-5 py-3.5 hover:border-gold-bright"
        >
          <span className="mono-label !mt-0 !text-[10px] !text-gold">Đang dở</span>
          <span className="flex-1 font-semibold">
            {MODE_LABELS[open.mode]} · {open.submitted}/{open.total} câu
          </span>
          <span className="text-[13px] text-ink-2">Làm tiếp</span>
          <ArrowRight />
        </Link>
      ) : null}

      <div className="grid gap-5 md:grid-cols-3">
        <ModeCard
          icon={<Icon size={20} d={<path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2" />} />}
          title="Luyện thông minh"
          desc="Hệ thống chọn câu theo bài bạn đang học, bài đến hạn ôn và độ khó vừa sức."
          action={
            <button type="button" disabled={busy} className={primaryBtn} onClick={() => start({ mode: "adaptive", size: adaptiveSize })}>
              Bắt đầu · {adaptiveSize} câu <ArrowRight />
            </button>
          }
        >
          {shortAdaptive ? (
            <p className="rounded-lg border border-gold/35 bg-gold-soft px-3 py-1.5 font-mono text-[10.5px] text-gold">
              Tự động rút ngắn còn 5 câu/phiên vì gần đây có phiên bỏ dở.
            </p>
          ) : null}
        </ModeCard>
        <ModeCard
          icon={<Icon size={20} d={<path d="M4 19V9M10 19V5M16 19v-7M22 19H2" />} />}
          title="Ôn bài yếu"
          desc="Gom các bài có mức thấp nhất để luyện chung một lượt."
          action={
            <button
              type="button"
              disabled={busy || weak.length === 0}
              className={primaryBtn}
              onClick={() => start({ mode: "practice", skill_ids: weak.map((w) => w.skill.id), size: 10 })}
            >
              {weak.length ? `Ôn ${weak.length} bài · 10 câu` : "Chưa có bài để ôn"} <ArrowRight />
            </button>
          }
        >
          {weak.length ? (
            <ul className="space-y-1.5">
              {weak.map((w) => (
                <li key={w.skill.id} className="flex items-center gap-2 text-[13.5px]">
                  <LevelIcon level={w.level} size={15} />
                  <span className="flex-1">{w.short}</span>
                  <span className="font-mono text-[10.5px] text-ink-3">{LEVEL_LABELS[w.level]}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </ModeCard>
        <ModeCard
          icon={<Icon size={20} d={<path d="M16 3h5v5M4 20 21 3M21 16v5h-5M15 15l6 6M4 4l5 5" />} />}
          title="Trộn tổng hợp"
          desc="Câu ngẫu nhiên từ mọi bài trong khóa, như một bài kiểm tra ngắn không tính giờ."
          action={
            <button type="button" disabled={busy} className={primaryBtn} onClick={() => start({ mode: "practice", size: mixSize })}>
              Bắt đầu · {mixSize} câu <ArrowRight />
            </button>
          }
        >
          <div className="flex gap-2">
            {SIZES.map((n) => (
              <button
                key={n}
                type="button"
                onClick={() => setMixSize(n)}
                className={`cursor-pointer rounded-full border px-3 py-1 font-mono text-[11px] ${
                  mixSize === n ? "border-accent bg-accent text-white" : "border-line bg-paper-2 text-ink-2 hover:border-accent"
                }`}
              >
                {n} câu
              </button>
            ))}
          </div>
        </ModeCard>
      </div>
      {startMutation.isError ? (
        <p className="mt-3 text-sm text-rose-700">
          {extractApiErrorMessage(startMutation.error, "Không tạo được phiên luyện.")}
        </p>
      ) : null}
      <section className="panel mt-8 overflow-hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-3 px-6 pt-5 pb-3">
          <div>
            <h2 className="font-serif text-[1.4rem] leading-tight font-medium">Luyện theo bài</h2>
            <p className="mt-0.5 text-xs text-ink-3">
              Bấm &ldquo;Luyện 10&rdquo; ở từng bài, hoặc đánh dấu nhiều bài để luyện gộp theo ý muốn.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {weak.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelectedSkills(weak.map((w) => w.skill.id))}
                className="cursor-pointer rounded-full border border-line bg-paper px-3 py-1 font-mono text-[10.5px] text-ink-2 hover:border-accent hover:text-accent-deep"
              >
                Chọn {weak.length} bài yếu
              </button>
            ) : null}
            {selectedSkills.length > 0 ? (
              <button
                type="button"
                onClick={() => setSelectedSkills([])}
                className="cursor-pointer rounded-full border border-line bg-paper px-3 py-1 font-mono text-[10.5px] text-ink-3 hover:text-ink"
              >
                Bỏ chọn ({selectedSkills.length})
              </button>
            ) : null}
          </div>
        </div>

        {selectedSkills.length > 0 ? (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-accent/25 bg-accent-soft/75 px-6 py-3.5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-mono text-[11px] font-semibold text-accent-deep uppercase">
                Đã chọn {selectedSkills.length} bài
              </span>
              <span className="text-ink-3">·</span>
              <span className="font-mono text-[11px] text-ink-2">Số câu:</span>
              {CUSTOM_SIZES.map((n) => (
                <button
                  key={n}
                  type="button"
                  onClick={() => setCustomSize(n)}
                  className={`cursor-pointer rounded-full border px-2.5 py-0.5 font-mono text-[10.5px] ${
                    customSize === n
                      ? "border-accent bg-accent text-white"
                      : "border-line bg-paper-2 text-ink-2 hover:border-accent"
                  }`}
                >
                  {n}
                </button>
              ))}
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={() =>
                start({
                  mode: "practice",
                  skill_ids: selectedSkills,
                  size: customSize,
                })
              }
              className={primaryBtn}
            >
              Luyện {selectedSkills.length} bài · {customSize} câu <ArrowRight />
            </button>
          </div>
        ) : null}

        {chapters.map((c) => (
          <div key={c.no} className="border-t border-line px-6 py-4">
            <div className="mb-2.5 font-mono text-[10.5px] tracking-[0.08em] text-ink-3 uppercase">
              Chương {c.no} · {c.title}
            </div>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {c.skills.map((v) => {
                const pct = Math.round(v.pMastery * 100);
                const checked = selectedSkills.includes(v.skill.id);
                return (
                  <div
                    key={v.skill.id}
                    className={`flex items-center gap-3 rounded-xl border px-4 py-3 transition-colors ${
                      checked
                        ? "border-accent bg-accent-soft/60"
                        : "border-line bg-paper"
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => toggleSkill(v.skill.id)}
                      aria-pressed={checked}
                      aria-label={`Chọn ${v.short} để luyện gộp`}
                      className={`grid h-5 w-5 flex-none cursor-pointer place-items-center rounded border transition ${
                        checked
                          ? "border-accent bg-accent text-white"
                          : "border-ink-3/60 bg-paper-2 hover:border-accent"
                      }`}
                    >
                      {checked ? <Check size={11} /> : null}
                    </button>
                    <LevelIcon level={v.level} size={18} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[14px] font-medium">{v.short}</div>
                      <div className="mt-1 flex items-center gap-2">
                        <div className="h-1 w-20 overflow-hidden rounded-full bg-accent/15">
                          <div
                            className="h-full rounded-full bg-accent"
                            style={{ width: `${v.attempts > 0 ? pct : 0}%` }}
                          />
                        </div>
                        <span className="font-mono text-[10px] text-ink-3">
                          {v.attempts > 0 ? `${pct}% · ${v.attempts} câu` : LEVEL_LABELS[v.level]}
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      disabled={busy}
                      onClick={() => start({ mode: "practice", skill_ids: [v.skill.id], size: 10 })}
                      className="cursor-pointer rounded-full border border-line bg-paper-2 px-3 py-1 font-mono text-[11px] text-accent-deep hover:border-accent disabled:opacity-60"
                    >
                      Luyện 10
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        ))}
      </section>

      <section className="panel mt-8 overflow-hidden">
        <div className="px-6 pt-5 pb-3">
          <h2 className="font-serif text-[1.4rem] leading-tight font-medium">Lịch sử luyện tập</h2>
        </div>
        {history.length === 0 ? (
          <p className="border-t border-line-soft px-6 py-8 text-center text-ink-2">Chưa có phiên nào.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[520px] text-sm">
              <thead>
                <tr className="border-t border-line-soft text-left">
                  {["Thời gian", "Loại", "Đúng", "Điểm", ""].map((h) => (
                    <th key={h} className="mono-label px-6 py-2.5 !text-[10px] font-normal">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {history.map((s) => {
                  const score = s.total ? Math.round((100 * s.correct) / s.total) : 0;
                  return (
                    <tr key={s.id} className="border-t border-line-soft">
                      <td className="px-6 py-3 font-mono text-[12px]">{shortDateTime(s.started_at)}</td>
                      <td className="px-6 py-3">{MODE_LABELS[s.mode]}</td>
                      <td className="px-6 py-3 font-mono text-[12px]">
                        {s.correct}/{s.total}
                      </td>
                      <td className="px-6 py-3">
                        <div className="flex items-center gap-2.5">
                          <div className="h-1 w-20 overflow-hidden rounded-full bg-accent/15">
                            <div className="h-full rounded-full bg-accent" style={{ width: `${score}%` }} />
                          </div>
                          <span className="font-mono text-[11px]">{score}%</span>
                        </div>
                      </td>
                      <td className="px-6 py-3 text-right">
                        <Link to={`/practice/sessions/${s.id}`} className={monoLink}>
                          Xem lại
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
