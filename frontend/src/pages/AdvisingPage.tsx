import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  useAddGrade,
  useAdvisingFinance,
  useAdvisingSummary,
  useCurriculum,
  useDeleteGrade,
  useGrades,
  useSimulate,
  useUpdateGrade,
  type FinanceOut,
  type GradeOut,
  type PlanOut,
  type SummaryOut,
} from "../api/advising";
import { extractApiErrorMessage } from "../api/errors";
import { recentTranscript, STATUS_LABELS, useMySupport } from "../api/support";
import { IconClose, IconMaximize, IconMessage, IconMinimize, IconRefresh } from "../components/Icons";
import { SupportDialog } from "../components/SupportDialog";
import { TutorChatPanel } from "../components/TutorChatPanel";
import { useTutorChat } from "../hooks/useTutorChat";

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

function SectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <div className="mb-3">
      <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
      {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
    </div>
  );
}

const fmt = (x: number | null | undefined, digits = 2) =>
  x === null || x === undefined ? "—" : x.toFixed(digits);

function Stat({ label, value, sub, tone = "text-ink" }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <div className="liquid-glass-surface rounded-[18px] px-4 py-3">
      <p className="text-[12px] text-muted">{label}</p>
      <p className={`mt-1 text-[22px] font-semibold tracking-[-0.015em] ${tone}`}>{value}</p>
      {sub && <p className="mt-0.5 text-[12px] text-muted">{sub}</p>}
    </div>
  );
}

function Chip({ children, tone = "neutral" }: { children: ReactNode; tone?: "neutral" | "warn" | "ok" }) {
  const cls = {
    neutral: "border-line bg-white/80 text-ink-2",
    warn: "border-[#F2C9B3] bg-[#FCF1EB] text-warn",
    ok: "border-brand/20 bg-brand-soft text-brand-ink",
  }[tone];
  return <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11.5px] ${cls}`}>{children}</span>;
}

function Overview({ s }: { s: SummaryOut }) {
  const gpaTone = s.warnings.some((w) => w.level === "warning") ? "text-warn" : "text-ink";
  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <Stat label="GPA tích lũy (thang 4)" value={fmt(s.gpa)} sub={s.classification ?? "Chưa có điểm"} tone={gpaTone} />
      <Stat
        label="Tín chỉ tích lũy"
        value={`${s.earned_credits}/${s.total_credits}`}
        sub={`Còn ${s.remaining_credits} tín chỉ để tốt nghiệp`}
      />
      <Stat
        label="Tín chỉ đang nợ"
        value={String(s.debt_credits)}
        sub={s.debts.length ? `${s.debts.length} môn chưa đạt` : "Không nợ môn"}
        tone={s.debt_credits ? "text-warn" : "text-ink"}
      />
      <Stat
        label="Đang ở"
        value={s.current_term ? `Học kỳ ${s.current_term}` : "—"}
        sub={s.year ? `Năm thứ ${s.year}` : undefined}
      />
    </div>
  );
}

function Warnings({ s }: { s: SummaryOut }) {
  if (!s.warnings.length) return null;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle title="Cảnh báo học tập" hint="So với ngưỡng trong quy chế mẫu, tính cho học kỳ gần nhất." />
      <ul className="space-y-2">
        {s.warnings.map((w) => (
          <li
            key={w.code}
            className={`flex flex-wrap items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5 text-[13px] ${
              w.level === "warning" ? "bg-[#FCF1EB] text-warn" : "bg-[#FFF8E6] text-[#8A5A00]"
            }`}
          >
            <span>
              <span className="font-semibold">{w.level === "warning" ? "Đã chạm ngưỡng" : "Sát ngưỡng"}:</span>{" "}
              {w.label} là <b>{w.value}</b>
            </span>
            <span className="text-[12px] opacity-80">ngưỡng {w.limit}</span>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Debts({ s, ask }: { s: SummaryOut; ask: (text: string, tag: string) => void }) {
  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Môn đang nợ"
        hint="Môn chặn nhiều môn sau đứng trước: nên ưu tiên học lại sớm nhất."
      />
      {s.debts.length === 0 ? (
        <p className="text-[13px] text-muted">Bạn không nợ môn nào.</p>
      ) : (
        <ul className="space-y-3">
          {s.debts.map((d) => (
            <li key={d.code} className="liquid-glass-surface rounded-[18px] p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <p className="text-[14px] font-semibold text-ink">
                    {d.code} · {d.title}
                  </p>
                  <p className="mt-0.5 text-[12px] text-muted">
                    {d.credits} tín chỉ · điểm {d.score10} · đã học {d.attempts} lần
                    {d.required ? " · bắt buộc" : " · tự chọn"}
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {d.course_id && (
                    <Link
                      to={`/lo-trinh?khoa=${d.course_id}`}
                      className="rounded-full border border-line bg-white px-3 py-1 text-[12px] text-ink-2 transition hover:border-brand/40 hover:text-brand-ink"
                    >
                      Ôn trước trong hệ thống
                    </Link>
                  )}
                  <button
                    type="button"
                    onClick={() =>
                      ask(`Mình đang nợ môn ${d.code}, nên học lại thế nào và khi nào?`, `Nợ môn ${d.code}`)
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-ink px-3 py-1 text-[12px] text-white transition hover:bg-black"
                  >
                    <IconMessage size={12} /> Hỏi cố vấn
                  </button>
                </div>
              </div>
              <div className="mt-2.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                {d.blocks.length ? (
                  <>
                    <span>Đang chặn {d.blocks.length} môn:</span>
                    {d.blocks.map((c) => (
                      <Chip key={c} tone={d.blocks_direct.includes(c) ? "warn" : "neutral"}>
                        {c}
                      </Chip>
                    ))}
                  </>
                ) : (
                  <span>Không chặn môn nào khác.</span>
                )}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function Improvements({ s, ask }: { s: SummaryOut; ask: (text: string, tag: string) => void }) {
  if (!s.improvements.length) return null;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Gợi ý cải thiện điểm"
        hint="Xếp theo mức tăng GPA tích lũy nếu học cải thiện đạt mức mục tiêu (lấy điểm cao nhất)."
      />
      <div className="overflow-x-auto">
        <table className="w-full text-[13px]">
          <thead className="text-left text-[12px] text-muted">
            <tr>
              <th className="py-1.5 pr-3 font-medium">Môn</th>
              <th className="py-1.5 pr-3 font-medium">Điểm hiện tại</th>
              <th className="py-1.5 pr-3 font-medium">Cần đạt</th>
              <th className="py-1.5 pr-3 font-medium">GPA tăng</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {s.improvements.map((i) => (
              <tr key={i.code} className="border-t border-line">
                <td className="py-2 pr-3 text-ink">
                  <b>{i.code}</b> · {i.title} <span className="text-muted">({i.credits} tc)</span>
                </td>
                <td className="py-2 pr-3">
                  {i.score10} ({i.letter})
                </td>
                <td className="py-2 pr-3">từ {i.target_min10}</td>
                <td className="py-2 pr-3 font-semibold text-brand-ink">+{fmt(i.gpa_gain)}</td>
                <td className="py-2 text-right">
                  <button
                    type="button"
                    onClick={() => ask(`Có nên học cải thiện môn ${i.code} không?`, `Cải thiện ${i.code}`)}
                    className="text-[12px] text-brand-ink hover:underline"
                  >
                    Hỏi cố vấn
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.honors.retake_credits > 0 && (
        <p className={`mt-3 text-[12px] ${s.honors.over ? "text-warn" : "text-muted"}`}>
          Đã học lại {s.honors.retake_credits} tín chỉ; vượt {s.honors.limit_credits} tín chỉ (5% chương trình) thì hạng
          tốt nghiệp Giỏi/Xuất sắc bị giảm một mức.
        </p>
      )}
    </Panel>
  );
}

const FINANCE_PROMPT = "Kỳ tới mình đang thiếu tiền, nên đăng ký thế nào và có hỗ trợ gì?";

const money = (x: number, currency: string) => `${x.toLocaleString("vi-VN")} ${currency}`;

function PlanCard({ p, currency }: { p: PlanOut; currency: string }) {
  return (
    <div className="liquid-glass-surface flex min-w-0 flex-col rounded-[18px] px-4 py-3">
      <div className="flex items-baseline justify-between gap-2">
        <p className="text-[13px] font-semibold text-ink">{p.label}</p>
        <p className="text-[12px] text-muted">{p.credits} tín chỉ</p>
      </div>
      <p className="mt-1 text-[22px] font-semibold tracking-[-0.015em] text-ink">{money(p.fee, currency)}</p>
      <p className="text-[12px] text-muted">học phí ước tính kỳ tới</p>
      <ul className="mt-3 space-y-1.5 text-[12.5px]">
        {p.subjects.map((x) => (
          <li key={x.code} className="flex items-start justify-between gap-2">
            <span className="min-w-0 text-ink-2">
              <b>{x.code}</b> · {x.title}{" "}
              {x.kind === "Học lại" ? <Chip tone="warn">Học lại</Chip> : <span className="text-muted">({x.credits} tc)</span>}
            </span>
            <span className="shrink-0 text-muted">{money(x.fee, currency)}</span>
          </li>
        ))}
        {p.other_credits > 0 && (
          <li className="flex items-start justify-between gap-2 text-muted">
            <span className="min-w-0">
              {p.other_label} ({p.other_credits} tc)
            </span>
            <span className="shrink-0">{money(p.fee - p.subjects.reduce((t, x) => t + x.fee, 0), currency)}</span>
          </li>
        )}
      </ul>
      <p className="mt-auto border-t border-line pt-2 text-[12px] text-muted">
        Còn {p.remaining_after} tín chỉ sau kỳ tới · khoảng <b className="text-ink">{p.terms_to_graduate} học kỳ</b> tới
        tốt nghiệp nếu giữ {p.load_per_term} tín chỉ/kỳ
      </p>
    </div>
  );
}

function Finance({ f, ask }: { f: FinanceOut; ask: (text: string, tag: string) => void }) {
  const saving = f.plans.find((p) => p.key === "saving");
  const full = f.plans.find((p) => p.key === "full");
  const sch = f.scholarship;
  return (
    <Panel className="px-5 py-4">
      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-[16px] font-semibold text-ink">Học phí &amp; hỗ trợ tài chính</h2>
          <p className="mt-0.5 text-[12px] text-muted">
            Đơn giá {money(f.price_per_credit, f.currency)}/tín chỉ, học lại tính hệ số {f.retake_factor}; mỗi học kỳ
            chính đăng ký {f.min_credits}–{f.max_credits} tín chỉ.
          </p>
        </div>
        <Chip>Số liệu mẫu</Chip>
      </div>
      <div className="grid gap-3 md:grid-cols-2">
        {f.plans.map((p) => (
          <PlanCard key={p.key} p={p} currency={f.currency} />
        ))}
      </div>
      {saving && full && f.fee_difference > 0 && (
        <p className="mt-3 text-[12.5px] text-ink-2">
          Phương án tiết kiệm đóng ít hơn <b>{money(f.fee_difference, f.currency)}</b> ở kỳ tới, nhưng cần khoảng{" "}
          {saving.terms_to_graduate} học kỳ thay vì {full.terms_to_graduate} để tốt nghiệp; tổng học phí cả khóa gần
          như không đổi.
        </p>
      )}
      {sch && (
        <div className="mt-4 rounded-[16px] border border-line bg-white/60 px-4 py-3">
          <div className="flex flex-wrap items-center gap-2">
            <p className="text-[13px] font-semibold text-ink">
              {sch.name} · học kỳ {sch.term}
            </p>
            <Chip tone={sch.eligible ? "ok" : "warn"}>{sch.eligible ? "Đủ điều kiện" : "Chưa đủ điều kiện"}</Chip>
          </div>
          <ul className="mt-2 grid gap-1 text-[12.5px] sm:grid-cols-3">
            {sch.conditions.map((c) => (
              <li key={c.label} className={c.ok ? "text-ink-2" : "text-warn"}>
                {c.ok ? "✓" : "✗"} {c.label} <span className="text-muted">({c.value})</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <div className="mt-3 flex flex-wrap items-center justify-between gap-3">
        <p className="min-w-0 flex-1 text-[11.5px] text-faint">
          {f.payment_deadline} Miễn giảm học phí, vay vốn ngân hàng chính sách, học bổng: hỏi cố vấn để xem điều kiện và
          nơi nộp hồ sơ. Nguồn số liệu: {f.source}.
        </p>
        <button
          type="button"
          onClick={() => ask(FINANCE_PROMPT, "Thiếu tiền kỳ tới")}
          className="inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[12px] font-medium text-white transition hover:bg-black"
        >
          <IconMessage size={13} />
          Hỏi cố vấn
        </button>
      </div>
    </Panel>
  );
}

function Simulator({ grades }: { grades: GradeOut[] }) {
  const sim = useSimulate();
  const [target, setTarget] = useState("3.2");
  const [code, setCode] = useState("");
  const [score, setScore] = useState("7");
  const [retakes, setRetakes] = useState<{ code: string; score10: number }[]>([]);
  const codes = useMemo(() => [...new Set(grades.map((g) => g.subject_code))].sort(), [grades]);

  const addRetake = () => {
    const sc = Number(score);
    if (!code || Number.isNaN(sc) || sc < 0 || sc > 10) return;
    setRetakes((prev) => [...prev.filter((r) => r.code !== code), { code, score10: sc }]);
  };
  const run = (e: FormEvent) => {
    e.preventDefault();
    const t = target.trim() ? Number(target) : null;
    sim.mutate({ target_gpa: t !== null && !Number.isNaN(t) ? t : null, retakes });
  };
  const r = sim.data;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Thử tính"
        hint="Thêm môn định học lại / cải thiện với điểm dự kiến, đặt GPA mục tiêu lúc ra trường."
      />
      <form onSubmit={run} className="space-y-3 text-[13px]">
        <div className="flex flex-wrap items-end gap-2">
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">Môn học lại</span>
            <select
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="liquid-glass-input h-[38px] rounded-full px-3"
            >
              <option value="">Chọn môn…</option>
              {codes.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">Điểm dự kiến</span>
            <input
              type="number"
              step="0.1"
              min={0}
              max={10}
              value={score}
              onChange={(e) => setScore(e.target.value)}
              className="liquid-glass-input h-[38px] w-[90px] rounded-full px-3"
            />
          </label>
          <button
            type="button"
            onClick={addRetake}
            className="h-[38px] rounded-full border border-line bg-white px-4 text-ink-2 hover:bg-page"
          >
            Thêm
          </button>
          <label className="ml-auto flex flex-col gap-1">
            <span className="text-[12px] text-muted">GPA mục tiêu khi ra trường</span>
            <input
              type="number"
              step="0.1"
              min={0}
              max={4}
              value={target}
              onChange={(e) => setTarget(e.target.value)}
              className="liquid-glass-input h-[38px] w-[110px] rounded-full px-3"
            />
          </label>
          <button
            type="submit"
            disabled={sim.isPending}
            className="h-[38px] rounded-full bg-ink px-5 text-white hover:bg-black disabled:opacity-50"
          >
            Tính
          </button>
        </div>
        {retakes.length > 0 && (
          <div className="flex flex-wrap gap-1.5">
            {retakes.map((x) => (
              <span
                key={x.code}
                className="inline-flex items-center gap-1 rounded-full border border-line bg-white px-2.5 py-0.5 text-[12px]"
              >
                {x.code}: {x.score10}
                <button
                  type="button"
                  aria-label={`Bỏ ${x.code}`}
                  onClick={() => setRetakes((p) => p.filter((y) => y.code !== x.code))}
                  className="text-muted hover:text-ink"
                >
                  <IconClose size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
      </form>
      {sim.error && <p className="mt-2 text-[12px] text-warn">{extractApiErrorMessage(sim.error, "Không tính được.")}</p>}
      {r && (
        <div className="mt-3 space-y-1.5 rounded-[16px] bg-brand-soft/60 px-4 py-3 text-[13px] text-ink-2">
          {r.applied.length > 0 && (
            <p>
              Sau khi học lại {r.applied.map((a) => `${a.code} (${a.score10})`).join(", ")}: GPA tích lũy{" "}
              <b>{fmt(r.gpa_before)}</b> → <b>{fmt(r.gpa_after)}</b> ({r.classification_after}), tích lũy{" "}
              {r.earned_after} tín chỉ.
            </p>
          )}
          {r.target && (
            <p>
              {r.target.needed_avg4 === null ? (
                <>Bạn đã học hết chương trình; GPA cuối là {fmt(r.target.best_possible)}.</>
              ) : r.target.feasible ? (
                <>
                  Để ra trường với GPA {r.target.target_gpa}: cần trung bình <b>{fmt(r.target.needed_avg4)}</b> (thang
                  4){r.target.needed_min10 ? `, tức khoảng ${r.target.needed_min10} điểm trở lên mỗi môn` : ""} trên{" "}
                  {r.target.remaining_credits} tín chỉ còn lại.
                </>
              ) : (
                <>
                  GPA {r.target.target_gpa} không còn đạt được: dù mọi môn còn lại đều điểm A, GPA cao nhất là{" "}
                  <b>{fmt(r.target.best_possible)}</b>.
                </>
              )}
            </p>
          )}
        </div>
      )}
    </Panel>
  );
}

function Transcript({ grades }: { grades: GradeOut[] }) {
  const curriculum = useCurriculum();
  const add = useAddGrade();
  const del = useDeleteGrade();
  const upd = useUpdateGrade();
  const [code, setCode] = useState("");
  const [custom, setCustom] = useState({ code: "", title: "", credits: "3" });
  const [term, setTerm] = useState("1");
  const [score, setScore] = useState("");
  const [editing, setEditing] = useState<{ id: number; value: string } | null>(null);

  const terms = useMemo(() => {
    const m = new Map<number, GradeOut[]>();
    for (const g of grades) m.set(g.term, [...(m.get(g.term) ?? []), g]);
    return [...m.entries()].sort((a, b) => a[0] - b[0]);
  }, [grades]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const sc = Number(score);
    if (score === "" || Number.isNaN(sc)) return;
    const isCustom = code === "__other";
    add.mutate(
      isCustom
        ? {
            subject_code: custom.code,
            title: custom.title,
            credits: Number(custom.credits),
            term: Number(term),
            score10: sc,
          }
        : { subject_code: code, term: Number(term), score10: sc },
      { onSuccess: () => setScore("") }
    );
  };

  const saveEdit = () => {
    if (!editing) return;
    const v = Number(editing.value);
    if (!Number.isNaN(v) && v >= 0 && v <= 10) upd.mutate({ id: editing.id, score10: v });
    setEditing(null);
  };

  const error = add.error ?? upd.error ?? del.error;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Bảng điểm của bạn"
        hint="Mỗi dòng là một lần học. Học lại hay cải thiện thì thêm dòng mới ở học kỳ sau. Bấm vào điểm để sửa."
      />
      <form onSubmit={submit} className="mb-4 flex flex-wrap items-end gap-2 text-[13px]">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Môn</span>
          <select
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="liquid-glass-input h-[38px] max-w-[260px] rounded-full px-3"
          >
            <option value="">Chọn môn…</option>
            {curriculum.data?.subjects.map((s) => (
              <option key={s.code} value={s.code}>
                {s.code} · {s.title} ({s.credits} tc)
              </option>
            ))}
            <option value="__other">Môn khác (tự nhập)…</option>
          </select>
        </label>
        {code === "__other" && (
          <>
            <input
              placeholder="Mã môn"
              value={custom.code}
              onChange={(e) => setCustom({ ...custom, code: e.target.value })}
              className="liquid-glass-input h-[38px] w-[100px] rounded-full px-3"
            />
            <input
              placeholder="Tên môn"
              value={custom.title}
              onChange={(e) => setCustom({ ...custom, title: e.target.value })}
              className="liquid-glass-input h-[38px] w-[160px] rounded-full px-3"
            />
            <input
              type="number"
              min={1}
              max={15}
              title="Số tín chỉ"
              value={custom.credits}
              onChange={(e) => setCustom({ ...custom, credits: e.target.value })}
              className="liquid-glass-input h-[38px] w-[70px] rounded-full px-3"
            />
          </>
        )}
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Học kỳ</span>
          <input
            type="number"
            min={1}
            max={20}
            value={term}
            onChange={(e) => setTerm(e.target.value)}
            className="liquid-glass-input h-[38px] w-[70px] rounded-full px-3"
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Điểm (thang 10)</span>
          <input
            type="number"
            step="0.1"
            min={0}
            max={10}
            value={score}
            onChange={(e) => setScore(e.target.value)}
            className="liquid-glass-input h-[38px] w-[90px] rounded-full px-3"
          />
        </label>
        <button
          type="submit"
          disabled={!code || score === "" || add.isPending}
          className="h-[38px] rounded-full bg-ink px-5 text-white hover:bg-black disabled:opacity-40"
        >
          Thêm điểm
        </button>
      </form>
      {error && <p className="mb-3 text-[12px] text-warn">{extractApiErrorMessage(error, "Không lưu được điểm.")}</p>}

      {terms.length === 0 ? (
        <p className="text-[13px] text-muted">
          Chưa có điểm nào. Nhập điểm các môn đã học để cố vấn tính GPA, nợ môn và gợi ý riêng cho bạn.
        </p>
      ) : (
        <div className="space-y-4">
          {terms.map(([t, rows]) => (
            <div key={t}>
              <p className="mb-1.5 text-[12px] font-semibold uppercase tracking-wide text-muted">Học kỳ {t}</p>
              <table className="w-full table-fixed text-[13px]">
                <colgroup>
                  <col />
                  <col className="w-[56px]" />
                  <col className="w-[72px]" />
                  <col className="w-[84px]" />
                  <col className="w-[28px]" />
                </colgroup>
                <tbody>
                  {rows.map((g) => (
                    <tr key={g.id} className="border-t border-line">
                      <td className="truncate py-1.5 pr-3 text-ink">
                        <b>{g.subject_code}</b> · {g.title}
                        {!g.in_curriculum && <span className="ml-1 text-[11px] text-faint">(ngoài CTĐT mẫu)</span>}
                      </td>
                      <td className="py-1.5 pr-3 text-muted">{g.credits} tc</td>
                      <td className="py-1.5 pr-3">
                        {editing?.id === g.id ? (
                          <input
                            autoFocus
                            type="number"
                            step="0.1"
                            min={0}
                            max={10}
                            value={editing.value}
                            onChange={(e) => setEditing({ id: g.id, value: e.target.value })}
                            onBlur={saveEdit}
                            onKeyDown={(e) => e.key === "Enter" && saveEdit()}
                            className="liquid-glass-input h-[30px] w-[70px] rounded-full px-2"
                          />
                        ) : (
                          <button
                            type="button"
                            onClick={() => setEditing({ id: g.id, value: String(g.score10) })}
                            className="hover:underline"
                            title="Sửa điểm"
                          >
                            {g.score10}
                          </button>
                        )}
                      </td>
                      <td className="py-1.5 pr-3">
                        <Chip tone={g.passed ? (g.point4 >= 3 ? "ok" : "neutral") : "warn"}>
                          {g.letter} · {g.point4.toFixed(1)}
                        </Chip>
                      </td>
                      <td className="py-1.5 text-right">
                        <button
                          type="button"
                          aria-label={`Xóa ${g.subject_code} học kỳ ${g.term}`}
                          onClick={() => del.mutate(g.id)}
                          className="text-muted hover:text-warn"
                        >
                          <IconClose size={13} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

function MySupport() {
  const mine = useMySupport();
  const rows = mine.data ?? [];
  if (rows.length === 0) return null;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle title="Yêu cầu hỗ trợ của tôi" hint="Gửi từ nút “Nhờ cán bộ” trong khung chat." />
      <ul className="space-y-2.5">
        {rows.map((r) => (
          <li key={r.id} className="rounded-[14px] border border-line bg-white/70 px-3.5 py-2.5 text-[12.5px]">
            <div className="flex flex-wrap items-center gap-1.5">
              <Chip tone={r.status === "done" ? "ok" : r.status === "new" ? "warn" : "neutral"}>
                {STATUS_LABELS[r.status]}
              </Chip>
              <Chip>{r.topic_label}</Chip>
              <span className="text-[11px] text-faint">{new Date(r.created_at).toLocaleString("vi-VN")}</span>
            </div>
            <p className="mt-1.5 text-ink-2">{r.question}</p>
            {r.staff_note && (
              <p className="mt-1.5 rounded-[10px] bg-brand-soft/70 px-2.5 py-1.5 text-brand-ink">
                Cán bộ nhắn: {r.staff_note}
              </p>
            )}
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function welcomeText(s: SummaryOut | undefined): string {
  if (!s || s.gpa === null) {
    return "Chào bạn, mình là cố vấn học vụ AI. Bạn nhập bảng điểm ở bên trái để mình tư vấn theo số liệu riêng của bạn: nợ môn, học lại, cải thiện điểm, cảnh báo học tập. Câu hỏi chung về quy chế thì cứ hỏi luôn nhé.";
  }
  const parts = [`GPA tích lũy của bạn hiện là ${fmt(s.gpa)} (${s.classification}).`];
  if (s.debts.length) parts.push(`Bạn đang nợ ${s.debts.length} môn, môn cần ưu tiên là ${s.debts[0].code}.`);
  if (s.warnings.some((w) => w.level === "warning")) parts.push("Bạn đang chạm ngưỡng cảnh báo học tập.");
  parts.push("Bạn muốn hỏi gì về nợ môn, học lại, cải thiện điểm hay đăng ký kỳ tới?");
  return parts.join(" ");
}

function AdvisingChat({
  summary,
  prompt,
  expanded,
  onToggleExpand,
}: {
  summary: SummaryOut | undefined;
  prompt: { id: number; text: string; tag: string } | null;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const chat = useTutorChat({ scope: "advising" });
  const { send } = chat;
  const [helpOpen, setHelpOpen] = useState(false);
  const closeHelp = useCallback(() => setHelpOpen(false), []);
  const lastQuestion = [...chat.items].reverse().find((it) => it.role === "learner")?.content ?? "";
  const last = useRef(0);
  useEffect(() => {
    if (!prompt || prompt.id === last.current) return;
    last.current = prompt.id;
    void send(prompt.text, prompt.tag);
  }, [prompt, send]);

  const quick = useMemo(() => {
    const list: string[] = [];
    if (summary?.debts.length) list.push(`Kỳ tới mình nên đăng ký học lại ${summary.debts[0].code} và môn gì?`);
    if (summary?.warnings.length) list.push("Làm sao để thoát cảnh báo học tập?");
    if (summary?.improvements.length) list.push("Muốn ra trường loại Giỏi thì mình cần làm gì?");
    list.push(FINANCE_PROMPT);
    list.push("Học cải thiện điểm thì tính điểm thế nào?");
    return list.slice(0, 4);
  }, [summary]);

  return (
    <>
      <TutorChatPanel
        title="Cố vấn học vụ AI"
        subtitle={<>Dựa trên bảng điểm của bạn và quy chế mẫu</>}
        aiMode={chat.aiMode}
        items={chat.items}
        loading={chat.loading}
        busy={chat.busy}
        welcome={welcomeText(summary)}
        quickPrompts={quick}
        placeholder="Ví dụ: mình nợ 2 môn, kỳ tới nên đăng ký thế nào?"
        sourceLabel="quy chế học vụ"
        fill
        headerActions={
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? "Thu nhỏ khung chat (Esc)" : "Phóng to khung chat"}
            aria-label={expanded ? "Thu nhỏ" : "Phóng to"}
            className="inline-flex h-[32px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] text-muted transition hover:bg-page hover:text-ink"
          >
            {expanded ? <IconMinimize size={13} /> : <IconMaximize size={13} />}
            {expanded ? "Thu nhỏ" : "Phóng to"}
          </button>
        }
  onSend={(text) => void send(text)}
        onReset={() => void chat.reset()}
        showTopic
        onEscalate={() => setHelpOpen(true)}
      />
      {helpOpen && (
        <SupportDialog
          onClose={closeHelp}
          defaultQuestion={lastQuestion}
          transcript={recentTranscript(chat.items)}
        />
      )}
    </>
  );
}

export function AdvisingPage() {
  const summary = useAdvisingSummary();
  const grades = useGrades();
  const finance = useAdvisingFinance();
  const seq = useRef(0);
  const [prompt, setPrompt] = useState<{ id: number; text: string; tag: string } | null>(null);
  const ask = (text: string, tag: string) => setPrompt({ id: ++seq.current, text, tag });
  const s = summary.data;
  const [chatExpanded, setChatExpanded] = useState(false);

  // Khung chat phóng to: khóa cuộn trang phía sau, Esc để thu nhỏ
  useEffect(() => {
    if (!chatExpanded) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setChatExpanded(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      document.body.style.overflow = prev;
      window.removeEventListener("keydown", onKey);
    };
  }, [chatExpanded]);

  return (
    <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_440px] 2xl:grid-cols-[minmax(0,1fr)_520px]">
      <div className="min-w-0 space-y-5">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">Tư vấn học vụ</h1>
          <p className="mt-1 text-[13px] text-muted">
            Nhập bảng điểm để hệ thống tính GPA, nợ môn, môn bị chặn, gợi ý cải thiện và cảnh báo học tập; cố vấn AI
            giải thích và trả lời theo đúng số liệu đó.
          </p>
          {s && (
            <p className="mt-2 text-[11.5px] text-faint">
              Chương trình: {s.program} · Quy chế: {s.rules_source}. Kết quả chỉ để tham khảo, hãy xác nhận với cố vấn
              học tập hoặc phòng Đào tạo.
            </p>
          )}
        </div>
        {summary.isPending && <div className="h-28 animate-pulse rounded-[24px] bg-white/80" />}
        {summary.error && (
          <Panel className="flex items-center justify-between px-5 py-4 text-[13px] text-warn">
            {extractApiErrorMessage(summary.error, "Không tải được số liệu học vụ.")}
            <button type="button" onClick={() => void summary.refetch()} className="text-muted hover:text-ink">
              <IconRefresh size={14} />
            </button>
          </Panel>
        )}
        {s && s.gpa !== null && (
          <>
            <Overview s={s} />
            <Warnings s={s} />
            <Debts s={s} ask={ask} />
            <Improvements s={s} ask={ask} />
            {s.next_subjects.length > 0 && (
              <Panel className="px-5 py-4">
                <SectionTitle title="Môn đăng ký được ngay" hint="Chưa học và đã đạt đủ môn tiên quyết." />
                <div className="flex flex-wrap gap-1.5">
                  {s.next_subjects.map((n) => (
                    <Chip key={n.code} tone="ok">
                      {n.code} · {n.title} ({n.credits} tc)
                    </Chip>
                  ))}
                </div>
              </Panel>
            )}
            {finance.data && <Finance f={finance.data} ask={ask} />}
            <Simulator grades={grades.data ?? []} />
          </>
        )}
        <MySupport />
        <Transcript grades={grades.data ?? []} />
      </div>
      <div
        className={`relative h-[640px] min-w-0 xl:sticky xl:top-6 xl:h-[calc(100vh-7rem)] xl:self-start ${
          chatExpanded ? "z-50" : ""
        }`}
      >
        {chatExpanded && (
          <div
            aria-hidden="true"
            onClick={() => setChatExpanded(false)}
            className="fixed inset-0 bg-ink/40 backdrop-blur-[2px]"
          />
        )}
        {/* Cùng một phần tử khi phóng to/thu nhỏ để khung chat không bị unmount, giữ nguyên lịch sử */}
        <div
          role={chatExpanded ? "dialog" : undefined}
          aria-modal={chatExpanded || undefined}
          aria-label={chatExpanded ? "Cố vấn học vụ AI (phóng to)" : undefined}
          className={
            chatExpanded
              ? "fixed inset-x-0 top-[3vh] mx-auto h-[94vh] w-[calc(100%-2rem)] max-w-[900px]"
              : "h-full"
          }
        >
          <AdvisingChat
            summary={s}
            prompt={prompt}
            expanded={chatExpanded}
            onToggleExpand={() => setChatExpanded((v) => !v)}
          />
        </div>
      </div>
    </div>
  );
}
