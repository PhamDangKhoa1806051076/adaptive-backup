import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router-dom";
import {
  useAdmissionCheck,
  useAdmissionInterest,
  useAdmissionPrograms,
  type AdmissionProgram,
  type Chance,
  type CheckIn,
  type CheckOut,
  type InterestOut,
  type ProgramsOut,
} from "../api/admissions";
import { extractApiErrorMessage } from "../api/errors";
import { recentTranscript } from "../api/support";
import { useAuth } from "../auth/useAuth";
import { IconArrowRight, IconMaximize, IconMessage, IconMinimize, IconRefresh } from "../components/Icons";
import { Logo } from "../components/Logo";
import { SupportDialog } from "../components/SupportDialog";
import { TutorChatPanel } from "../components/TutorChatPanel";
import { useAdmissionChat } from "../hooks/useAdmissionChat";

type Ask = (text: string, tag: string) => void;

function Panel({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <section className={`liquid-glass-card rounded-[24px] ${className}`}>{children}</section>;
}

function SectionTitle({ title, hint, right }: { title: string; hint?: ReactNode; right?: ReactNode }) {
  return (
    <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0">
        <h2 className="text-[16px] font-semibold text-ink">{title}</h2>
        {hint && <p className="mt-0.5 text-[12px] text-muted">{hint}</p>}
      </div>
      {right}
    </div>
  );
}

function SampleBadge() {
  return (
    <span
      title="Ngành, chỉ tiêu, điểm chuẩn và học phí là số giả định để thử tư vấn"
      className="inline-flex shrink-0 items-center rounded-full border border-[#F2C9B3] bg-[#FCF1EB] px-2.5 py-0.5 text-[11.5px] font-medium text-warn"
    >
      Số liệu mẫu
    </span>
  );
}

const CHANCE_TONE: Record<Chance, string> = {
  high: "border-brand/20 bg-brand-soft text-brand-ink",
  consider: "border-[#EBD9A6] bg-[#FBF5E4] text-[#8A6A12]",
  low: "border-[#F2C9B3] bg-[#FCF1EB] text-warn",
};

const num = (x: number) => x.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const signed = (x: number) => `${x > 0 ? "+" : ""}${num(x)}`;

// --- Ngành đào tạo -----------------------------------------------------------------------------

function CutoffBars({ values }: { values: { year: number; score: number }[] }) {
  const min = Math.min(...values.map((v) => v.score)) - 1.5;
  const max = Math.max(...values.map((v) => v.score));
  return (
    <div className="flex items-end gap-2">
      {values.map((v) => (
        <div key={v.year} className="flex flex-col items-center gap-1">
          <span className="text-[11.5px] font-semibold text-ink">{num(v.score)}</span>
          <span
            className="w-8 rounded-t-[6px] bg-brand/70"
            style={{ height: `${10 + ((v.score - min) / (max - min || 1)) * 26}px` }}
          />
          <span className="text-[10.5px] text-muted">{v.year}</span>
        </div>
      ))}
    </div>
  );
}

function ProgramCard({ p, data, ask }: { p: AdmissionProgram; data: ProgramsOut; ask: Ask }) {
  const label = (m: string) => data.methods.find((x) => x.code === m)?.label ?? m;
  const latest = (m: string) => p.cutoffs[m]?.at(-1);
  return (
    <article className="liquid-glass-surface flex min-w-0 flex-col rounded-[20px] p-4">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink">{p.title}</h3>
          <p className="text-[11.5px] text-muted">
            Mã {p.code} · Chỉ tiêu mẫu {p.quota}
          </p>
        </div>
        <div className="flex flex-wrap justify-end gap-1">
          {p.combos.map((c) => (
            <span key={c} className="rounded-full border border-line bg-white/80 px-2 py-0.5 text-[11px] text-ink-2">
              {c}
            </span>
          ))}
        </div>
      </div>
      <p className="mt-2 text-[12.5px] leading-relaxed text-ink-2">{p.summary}</p>
      <div className="mt-3 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="mb-1 text-[11px] text-muted">Điểm chuẩn mẫu · {label("thpt")}</p>
          <CutoffBars values={p.cutoffs.thpt ?? []} />
        </div>
        <ul className="space-y-0.5 text-right text-[11.5px] text-muted">
          {Object.keys(p.cutoffs)
            .filter((m) => m !== "thpt")
            .map((m) => (
              <li key={m}>
                {label(m)} {latest(m)?.year}: <b className="text-ink-2">{num(latest(m)?.score ?? 0)}</b>
              </li>
            ))}
        </ul>
      </div>
      <p className="mt-3 text-[12px] text-muted">
        <span className="text-ink-2">Làm gì sau khi ra trường:</span> {p.careers.join(" · ")}
      </p>
      <button
        type="button"
        onClick={() => ask(`Ngành ${p.title} học gì, ra trường làm gì?`, p.title)}
        className="mt-3 inline-flex w-fit items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-ink"
      >
        <IconMessage size={12} /> Hỏi AI về ngành này
      </button>
    </article>
  );
}

// --- Đối chiếu điểm ----------------------------------------------------------------------------

function ScoreChecker({
  data,
  onChecked,
  ask,
}: {
  data: ProgramsOut;
  onChecked: (input: CheckIn, out: CheckOut) => void;
  ask: Ask;
}) {
  const check = useAdmissionCheck();
  const [combo, setCombo] = useState(data.combos[1]?.code ?? data.combos[0]?.code ?? "");
  const [scores, setScores] = useState(["8", "7.5", "8"]);
  const [area, setArea] = useState("KV3");
  const [group, setGroup] = useState("");
  const subjects = data.combos.find((c) => c.code === combo)?.subjects ?? [];
  const r = check.data;

  const run = (e: FormEvent) => {
    e.preventDefault();
    const nums = scores.map((s) => Number(s.replace(",", ".")));
    if (nums.some((x) => Number.isNaN(x) || x < 0 || x > 10)) return;
    const input = { combo, scores: nums, area, group };
    check.mutate(input, { onSuccess: (out) => onChecked(input, out) });
  };

  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Đối chiếu điểm"
        hint={`Nhập điểm 3 môn thi tốt nghiệp THPT; hệ thống cộng điểm ưu tiên và so với điểm chuẩn mẫu năm ${data.years.at(-1)}.`}
        right={<SampleBadge />}
      />
      <form onSubmit={run} className="flex flex-wrap items-end gap-2 text-[13px]">
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Tổ hợp</span>
          <select
            value={combo}
            onChange={(e) => setCombo(e.target.value)}
            className="liquid-glass-input h-[38px] rounded-full px-3"
          >
            {data.combos.map((c) => (
              <option key={c.code} value={c.code}>
                {c.code} ({c.subjects.join(", ")})
              </option>
            ))}
          </select>
        </label>
        {subjects.map((s, i) => (
          <label key={s} className="flex flex-col gap-1">
            <span className="text-[12px] text-muted">{s}</span>
            <input
              type="number"
              step="0.05"
              min={0}
              max={10}
              required
              value={scores[i]}
              onChange={(e) => setScores((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
              className="liquid-glass-input h-[38px] w-[82px] rounded-full px-3"
            />
          </label>
        ))}
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Khu vực</span>
          <select
            value={area}
            onChange={(e) => setArea(e.target.value)}
            className="liquid-glass-input h-[38px] rounded-full px-3"
          >
            {data.areas.map((a) => (
              <option key={a.code} value={a.code}>
                {a.label} (+{num(a.points)})
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[12px] text-muted">Đối tượng ưu tiên</span>
          <select
            value={group}
            onChange={(e) => setGroup(e.target.value)}
            className="liquid-glass-input h-[38px] max-w-[230px] rounded-full px-3"
          >
            {data.groups.map((g) => (
              <option key={g.code} value={g.code}>
                {g.code ? `${g.label} (+${num(g.points)})` : g.label}
              </option>
            ))}
          </select>
        </label>
        <button
          type="submit"
          disabled={check.isPending}
          className="h-[38px] rounded-full bg-ink px-5 text-white hover:bg-black disabled:opacity-50"
        >
          Đối chiếu
        </button>
      </form>
      {check.error && (
        <p className="mt-2 text-[12px] text-warn">{extractApiErrorMessage(check.error, "Không tính được.")}</p>
      )}
      {r && (
        <div className="mt-4 space-y-3">
          <p className="rounded-[16px] bg-brand-soft/60 px-4 py-2.5 text-[13px] text-ink-2">
            Tổng 3 môn <b>{num(r.raw_total)}</b> + điểm ưu tiên <b>{num(r.priority)}</b> = điểm xét tuyển{" "}
            <b className="text-[15px] text-ink">{num(r.total)}</b>
            {r.priority > 0 && r.raw_total >= 22.5 && (
              <span className="text-muted"> (tổng từ 22,5 trở lên nên điểm ưu tiên được tính giảm dần)</span>
            )}
          </p>
          <div className="overflow-x-auto">
            <table className="w-full min-w-[560px] text-left text-[12.5px]">
              <thead className="text-[11.5px] text-muted">
                <tr className="border-b border-line">
                  <th className="py-2 pr-2 font-medium">Ngành</th>
                  <th className="py-2 pr-2 font-medium">Điểm chuẩn mẫu {r.year}</th>
                  <th className="py-2 pr-2 font-medium">Chênh lệch</th>
                  <th className="py-2 pr-2 font-medium">Khả năng</th>
                  <th className="py-2 font-medium">3 năm gần đây</th>
                </tr>
              </thead>
              <tbody>
                {r.programs.map((p) => (
                  <tr key={p.code} className="border-b border-line/60 last:border-0">
                    <td className="py-2 pr-2 font-medium text-ink">{p.title}</td>
                    <td className="py-2 pr-2">{num(p.cutoff)}</td>
                    <td className={`py-2 pr-2 font-semibold ${p.diff >= 0 ? "text-brand-ink" : "text-warn"}`}>
                      {signed(p.diff)}
                    </td>
                    <td className="py-2 pr-2">
                      <span className={`inline-block rounded-full border px-2.5 py-0.5 text-[11.5px] ${CHANCE_TONE[p.chance]}`}>
                        {p.chance_label}
                      </span>
                    </td>
                    <td className="py-2 text-muted">
                      {p.trend.values.map(num).join(" → ")} ({p.trend.direction})
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {r.not_accepting.length > 0 && (
            <p className="text-[12px] text-muted">
              Không xét tổ hợp {r.combo}:{" "}
              {r.not_accepting.map((p) => `${p.title} (xét ${p.combos.join(", ")})`).join("; ")}.
            </p>
          )}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11.5px] text-faint">
              Chênh lệch từ +1 trở lên: khả năng cao; từ −1 đến dưới +1: cân nhắc; dưới −1: khả năng thấp. Đây là quy
              ước của công cụ, điểm chuẩn thật thay đổi mỗi năm.
            </p>
            <button
              type="button"
              onClick={() =>
                ask(
                  `Với ${num(r.total)} điểm tổ hợp ${r.combo}, em nên chọn ngành nào?`,
                  "Kết quả đối chiếu điểm"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-ink"
            >
              <IconMessage size={12} /> Hỏi AI về kết quả này
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

// --- Trắc nghiệm sở thích ----------------------------------------------------------------------

const SCALE = ["0", "1", "2", "3", "4", "5"];

function InterestQuiz({ data, ask }: { data: ProgramsOut; ask: Ask }) {
  const quiz = useAdmissionInterest();
  const [answers, setAnswers] = useState<number[]>(() => data.questions.map(() => 3));
  const r: InterestOut | undefined = quiz.data;
  return (
    <Panel className="px-5 py-4">
      <SectionTitle
        title="Trắc nghiệm sở thích"
        hint="7 câu, chọn mức 0 (không thích) đến 5 (rất thích). Hệ thống so với đặc điểm từng ngành."
      />
      <ol className="space-y-2.5">
        {data.questions.map((q, i) => (
          <li key={q.dimension} className="flex flex-wrap items-center justify-between gap-2">
            <span className="min-w-0 flex-1 text-[13px] text-ink-2">
              {i + 1}. {q.text}
            </span>
            <div role="radiogroup" aria-label={`Câu ${i + 1}`} className="flex shrink-0 gap-1">
              {SCALE.map((s, v) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={answers[i] === v}
                  onClick={() => setAnswers((prev) => prev.map((x, j) => (j === i ? v : x)))}
                  className={`h-[30px] w-[30px] rounded-full border text-[12px] transition ${
                    answers[i] === v
                      ? "border-brand bg-brand text-white"
                      : "border-line bg-white text-ink-2 hover:border-brand/40"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <div className="mt-3 flex justify-end">
        <button
          type="button"
          disabled={quiz.isPending}
          onClick={() => quiz.mutate(answers)}
          className="h-[38px] rounded-full bg-ink px-5 text-[13px] text-white hover:bg-black disabled:opacity-50"
        >
          Xem ngành phù hợp
        </button>
      </div>
      {quiz.error && (
        <p className="mt-2 text-[12px] text-warn">{extractApiErrorMessage(quiz.error, "Không tính được.")}</p>
      )}
      {r && (
        <div className="mt-4 space-y-2">
          {r.programs.map((p, i) => (
            <div key={p.code} className="liquid-glass-surface rounded-[16px] px-4 py-2.5">
              <div className="flex items-center justify-between gap-2 text-[13px]">
                <span className={i === 0 ? "font-semibold text-ink" : "text-ink-2"}>
                  {i === 0 && "Gợi ý: "}
                  {p.title}
                </span>
                <span className="font-semibold text-brand-ink">{p.match}%</span>
              </div>
              <div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-line">
                <div className="h-full rounded-full bg-brand" style={{ width: `${p.match}%` }} />
              </div>
              {p.reasons.length > 0 && (
                <p className="mt-1 text-[11.5px] text-muted">Hợp vì em thích: {p.reasons.join(", ")}</p>
              )}
            </div>
          ))}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <p className="text-[12px] text-muted">
              {r.note}{" "}
              <Link to="/register" className="font-medium text-brand-ink hover:text-brand-deep">
                Tạo tài khoản
              </Link>{" "}
              rồi mở{" "}
              <Link to="/dinh-huong" className="font-medium text-brand-ink hover:text-brand-deep">
                Định hướng
              </Link>
              .
            </p>
            <button
              type="button"
              onClick={() =>
                ask(
                  `Em hợp nhất với ngành ${r.programs[0]?.title} (${r.programs[0]?.match}%). Ngành này học gì và cần chuẩn bị gì?`,
                  "Kết quả trắc nghiệm"
                )
              }
              className="inline-flex items-center gap-1.5 rounded-full border border-line bg-white px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-ink"
            >
              <IconMessage size={12} /> Hỏi AI về ngành gợi ý
            </button>
          </div>
        </div>
      )}
    </Panel>
  );
}

// --- Chat --------------------------------------------------------------------------------------

const WELCOME =
  "Chào bạn! Mình là tư vấn viên tuyển sinh AI của khoa CNTT. Bạn có thể hỏi về ngành học, tổ hợp xét " +
  "tuyển, điểm chuẩn, điểm ưu tiên, học phí. Lưu ý: điểm chuẩn, chỉ tiêu và học phí ở đây là **số liệu " +
  "mẫu**, hãy đối chiếu đề án tuyển sinh chính thức của trường.";

const QUICK = ["Ngành CNPM học gì?", "Em được 24 điểm A01 có đỗ không?", "Học phí bao nhiêu?"];

function AdmissionChat({
  aiMode,
  check,
  prompt,
  expanded,
  onToggleExpand,
}: {
  aiMode: "fake" | "ollama" | null;
  check: { input: CheckIn; out: CheckOut } | null;
  prompt: { id: number; text: string; tag: string } | null;
  expanded: boolean;
  onToggleExpand: () => void;
}) {
  const chat = useAdmissionChat(check?.input ?? null);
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
  const quick = useMemo(
    () =>
      check
        ? [`Với ${num(check.out.total)} điểm ${check.out.combo}, em nên chọn ngành nào?`, ...QUICK]
        : QUICK,
    [check]
  );
  return (
    <>
      <TutorChatPanel
        title="Tư vấn tuyển sinh AI"
        subtitle={<>Dựa trên tài liệu tuyển sinh mẫu, không lưu lịch sử</>}
        aiMode={aiMode}
        items={chat.items}
        loading={false}
        busy={chat.busy}
        welcome={WELCOME}
        quickPrompts={quick}
        placeholder="Ví dụ: em được 22 điểm D01 thì chọn ngành nào?"
        sourceLabel="tài liệu tuyển sinh"
        maxLength={500}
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
        onReset={chat.reset}
        showTopic
        onEscalate={() => setHelpOpen(true)}
      />
      {helpOpen && (
        <SupportDialog
          onClose={closeHelp}
          defaultQuestion={lastQuestion}
          transcript={recentTranscript(chat.items)}
          isPublic
        />
      )}
    </>
  );
}

// --- Trang -------------------------------------------------------------------------------------

export function AdmissionsPage() {
  const { isAuthenticated } = useAuth();
  const programs = useAdmissionPrograms();
  const data = programs.data;
  const [check, setCheck] = useState<{ input: CheckIn; out: CheckOut } | null>(null);
  const seq = useRef(0);
  const [prompt, setPrompt] = useState<{ id: number; text: string; tag: string } | null>(null);
  const ask: Ask = (text, tag) => setPrompt({ id: ++seq.current, text, tag });
  // Vào từ trang đăng nhập (đã cuộn xuống nút liên kết) thì bắt đầu từ đầu trang
  useEffect(() => {
    window.scrollTo(0, 0);
  }, []);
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
    <div className="liquid-glass-canvas min-h-screen px-3 py-4 sm:px-6 sm:py-6">
      <header className="mx-auto flex max-w-[1440px] items-center justify-between gap-3 px-1 pb-5">
        <Link to="/tuyen-sinh" aria-label="luma" className="w-fit">
          <Logo />
        </Link>
        <nav className="flex items-center gap-2 text-[13px]">
          {isAuthenticated ? (
            <Link
              to="/"
              className="inline-flex items-center gap-1 rounded-full bg-ink px-4 py-2 font-medium text-white hover:bg-black"
            >
              Vào trang học <IconArrowRight size={14} />
            </Link>
          ) : (
            <>
              <Link to="/login" className="rounded-full px-3 py-2 text-ink-2 hover:bg-white/70">
                Đăng nhập
              </Link>
              <Link
                to="/register"
                className="inline-flex items-center gap-1 rounded-full bg-ink px-4 py-2 font-medium text-white hover:bg-black"
              >
                Tạo tài khoản <IconArrowRight size={14} />
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto grid max-w-[1440px] gap-6 xl:grid-cols-[minmax(0,1fr)_440px] 2xl:grid-cols-[minmax(0,1fr)_500px]">
        <div className="min-w-0 space-y-5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-[26px] font-semibold tracking-[-0.01em] text-ink">Tư vấn tuyển sinh khoa CNTT</h1>
              <SampleBadge />
            </div>
            <p className="mt-1 text-[13px] text-muted">
              Xem các ngành, đối chiếu điểm thi với điểm chuẩn các năm, làm trắc nghiệm sở thích và hỏi tư vấn viên AI.
              Không cần đăng nhập.
            </p>
            {data && (
              <p className="mt-2 rounded-[14px] border border-[#F2C9B3] bg-[#FCF1EB]/80 px-3 py-2 text-[12px] text-warn">
                {data.note} Nguồn: {data.source}.
              </p>
            )}
          </div>

          {programs.isPending && <div className="h-40 animate-pulse rounded-[24px] bg-white/80" />}
          {programs.error && (
            <Panel className="flex items-center justify-between px-5 py-4 text-[13px] text-warn">
              {extractApiErrorMessage(programs.error, "Không tải được dữ liệu tuyển sinh.")}
              <button type="button" onClick={() => void programs.refetch()} className="text-muted hover:text-ink">
                <IconRefresh size={14} />
              </button>
            </Panel>
          )}
          {data && (
            <>
              <Panel className="px-5 py-4">
                <SectionTitle
                  title="Ngành đào tạo"
                  hint={`Điểm chuẩn mẫu ${data.years[0]}–${data.years.at(-1)} theo phương thức xét điểm thi THPT (thang 30).`}
                  right={<SampleBadge />}
                />
                <div className="grid gap-3 lg:grid-cols-2">
                  {data.programs.map((p) => (
                    <ProgramCard key={p.code} p={p} data={data} ask={ask} />
                  ))}
                </div>
              </Panel>
              <ScoreChecker data={data} onChecked={(input, out) => setCheck({ input, out })} ask={ask} />
              <InterestQuiz data={data} ask={ask} />
            </>
          )}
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
            aria-label={chatExpanded ? "Tư vấn tuyển sinh AI (phóng to)" : undefined}
            className={
              chatExpanded
                ? "fixed inset-x-0 top-[3vh] mx-auto h-[94vh] w-[calc(100%-2rem)] max-w-[900px]"
                : "h-full"
            }
          >
            <AdmissionChat
              aiMode={data?.ai_mode ?? null}
              check={check}
              prompt={prompt}
              expanded={chatExpanded}
              onToggleExpand={() => setChatExpanded((v) => !v)}
            />
          </div>
        </div>
      </main>
    </div>
  );
}
