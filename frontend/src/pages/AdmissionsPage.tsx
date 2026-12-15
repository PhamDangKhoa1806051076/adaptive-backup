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
import { IconMaximize, IconMinimize } from "../components/Icons";
import { Logo } from "../components/Logo";
import { SupportDialog } from "../components/SupportDialog";
import { TutorChatPanel } from "../components/TutorChatPanel";
import { useAdmissionChat } from "../hooks/useAdmissionChat";

type Ask = (text: string, tag: string) => void;

function SectionTitle({ title, hint }: { title: string; hint: ReactNode }) {
  return (
    <div>
      <h2 className="text-[22px] font-semibold leading-[30px] tracking-[-0.005em] text-ink sm:text-[24px] sm:leading-[32px]">
        {title}
      </h2>
      <p className="mt-1 text-pretty text-muted">{hint}</p>
    </div>
  );
}

const TEXT_LINK =
  "text-left text-[14px] font-medium leading-[22px] text-brand-ink underline underline-offset-4 decoration-brand/40 transition hover:decoration-brand-ink";
const BUTTON =
  "inline-flex h-[44px] items-center justify-center whitespace-nowrap rounded-[6px] bg-ink px-4 sm:px-5 text-[14px] font-medium text-white transition hover:bg-black disabled:opacity-50";
const FIELD_LABEL = "text-[14px] leading-[22px] text-muted";

const CHANCE_TONE: Record<Chance, string> = {
  high: "text-brand-ink",
  consider: "text-[#8A6A12]",
  low: "text-[#b4561f]",
};

const num = (x: number) => x.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
const signed = (x: number) => `${x > 0 ? "+" : ""}${num(x)}`;
/** "Kỹ sư mạng" → "kỹ sư mạng" để ghép vào giữa câu; giữ nguyên chữ viết tắt như "AI". */
const midSentence = (x: string) =>
  x[1] === x[1]?.toUpperCase() ? x : x.charAt(0).toLowerCase() + x.slice(1);

// --- Ngành đào tạo -----------------------------------------------------------------------------

const METHOD_SHORT: Record<string, string> = { thpt: "Thi THPT", hoc_ba: "Học bạ", dgnl: "Đánh giá NL" };

function CutoffTable({ p, data }: { p: AdmissionProgram; data: ProgramsOut }) {
  const last = data.years.at(-1);
  return (
    <table className="w-full max-w-[400px] self-start text-right text-[14px] leading-[22px] tabular-nums text-muted">
      <caption className="sr-only">Điểm chuẩn mẫu ngành {p.title}</caption>
      <thead>
        <tr>
          <th scope="col" className="pb-1.5 text-left font-normal">
            Điểm chuẩn
          </th>
          {data.years.map((y) => (
            <th key={y} scope="col" className="pb-1.5 font-normal">
              {y}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>
        {data.methods
          .filter((m) => p.cutoffs[m.code]?.length)
          .map((m) => (
            <tr key={m.code}>
              <th scope="row" title={m.label} className="py-[3px] text-left font-normal">
                {METHOD_SHORT[m.code] ?? m.label}
              </th>
              {data.years.map((y) => {
                const hit = p.cutoffs[m.code].find((v) => v.year === y);
                return (
                  <td key={y} className={`py-[3px] ${y === last ? "font-semibold text-ink" : ""}`}>
                    {hit ? num(hit.score) : "–"}
                  </td>
                );
              })}
            </tr>
          ))}
      </tbody>
    </table>
  );
}

function ProgramRow({ p, data, ask }: { p: AdmissionProgram; data: ProgramsOut; ask: Ask }) {
  return (
    <article className="grid gap-x-12 gap-y-5 border-t border-line py-7 md:grid-cols-[minmax(0,1fr)_280px]">
      <div className="min-w-0">
        <h3 className="text-[19px] font-semibold leading-[28px] text-ink">{p.title}</h3>
        <p className="text-pretty text-[14px] leading-[22px] text-muted">
          Mã {p.code}, chỉ tiêu {p.quota}. Xét {p.combos.join(", ")}
        </p>
        <p className="mt-3 text-pretty">{p.summary}</p>
        <p className="mt-2 text-pretty">Ra trường làm {p.careers.map(midSentence).join(", ")}.</p>
        <button
          type="button"
          onClick={() => ask(`Ngành ${p.title} học gì, ra trường làm gì?`, p.title)}
          className={`${TEXT_LINK} mt-3`}
        >
          Hỏi AI về ngành này
        </button>
      </div>
      <CutoffTable p={p} data={data} />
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
    <section>
      <SectionTitle
        title="Đối chiếu điểm"
        hint={`Nhập điểm 3 môn thi tốt nghiệp THPT. Hệ thống cộng điểm ưu tiên rồi so với điểm chuẩn mẫu năm ${data.years.at(-1)}.`}
      />
      <form onSubmit={run} className="mt-6 space-y-5">
        <div className="grid gap-x-6 gap-y-5 sm:grid-cols-2 md:grid-cols-[1.35fr_1fr_1.35fr]">
          <label className="flex min-w-0 flex-col">
            <span className={FIELD_LABEL}>Tổ hợp</span>
            <select value={combo} onChange={(e) => setCombo(e.target.value)} className="line-field w-full">
              {data.combos.map((c) => (
                <option key={c.code} value={c.code}>
                  {c.code} ({c.subjects.join(", ")})
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col">
            <span className={FIELD_LABEL}>Khu vực</span>
            <select value={area} onChange={(e) => setArea(e.target.value)} className="line-field w-full">
              {data.areas.map((a) => (
                <option key={a.code} value={a.code}>
                  {a.label} (+{num(a.points)})
                </option>
              ))}
            </select>
          </label>
          <label className="flex min-w-0 flex-col">
            <span className={FIELD_LABEL}>Đối tượng ưu tiên</span>
            <select value={group} onChange={(e) => setGroup(e.target.value)} className="line-field w-full">
              {data.groups.map((g) => (
                <option key={g.code} value={g.code}>
                  {g.code ? `${g.label} (+${num(g.points)})` : g.label}
                </option>
              ))}
            </select>
          </label>
        </div>
        <div className="flex flex-wrap items-end gap-x-6 gap-y-5">
          {subjects.map((s, i) => (
            <label key={s} className="flex w-[calc((100%-3rem)/3)] flex-col sm:w-[110px]">
              <span className={FIELD_LABEL}>{s}</span>
              <input
                type="number"
                step="0.05"
                min={0}
                max={10}
                required
                value={scores[i]}
                onChange={(e) => setScores((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                className="line-field w-full tabular-nums"
              />
            </label>
          ))}
          <button type="submit" disabled={check.isPending} className={`${BUTTON} w-full sm:w-auto`}>
            Đối chiếu
          </button>
        </div>
      </form>
      {check.error && (
        <p className="mt-3 text-[14px] text-[#b4561f]">{extractApiErrorMessage(check.error, "Không tính được.")}</p>
      )}
      {r && (
        <div className="mt-8">
          <p className="flex flex-wrap items-baseline gap-x-3 text-muted">
            <b className="text-[32px] font-semibold leading-[40px] tracking-[-0.005em] text-ink">{num(r.total)}</b>
            <span>
              điểm xét tuyển = tổng 3 môn {num(r.raw_total)} + ưu tiên {num(r.priority)}
              {r.priority > 0 && r.raw_total >= 22.5 && " (tổng từ 22,5 trở lên nên điểm ưu tiên được tính giảm dần)"}
            </span>
          </p>
          <table className="mt-3 w-full text-left text-[14px] leading-[22px]">
            <thead className="align-bottom text-muted">
              <tr>
                <th className="py-2 pr-3 font-normal">Ngành</th>
                <th className="py-2 pr-3 font-normal">Điểm chuẩn {r.year}</th>
                <th className="py-2 pr-3 font-normal">Chênh lệch</th>
                <th className="py-2 pr-3 font-normal">Khả năng</th>
                <th className="hidden py-2 font-normal sm:table-cell">3 năm gần đây</th>
              </tr>
            </thead>
            <tbody className="tabular-nums">
              {r.programs.map((p) => (
                <tr key={p.code} className="border-t border-line align-top">
                  <td className="py-[11px] pr-3 font-medium text-ink">{p.title}</td>
                  <td className="py-[11px] pr-3 text-ink">{num(p.cutoff)}</td>
                  <td className="py-[11px] pr-3 font-semibold text-ink">{signed(p.diff)}</td>
                  <td className={`py-[11px] pr-3 font-medium ${CHANCE_TONE[p.chance]}`}>{p.chance_label}</td>
                  <td className="hidden py-[11px] text-muted sm:table-cell">
                    {p.trend.values.map(num).join(" → ")} ({p.trend.direction})
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.not_accepting.length > 0 && (
            <p className="mt-3 text-[14px] leading-[22px] text-muted">
              Không xét tổ hợp {r.combo}:{" "}
              {r.not_accepting.map((p) => `${p.title} (xét ${p.combos.join(", ")})`).join("; ")}.
            </p>
          )}
          <p className="mt-3 max-w-[72ch] text-[14px] leading-[22px] text-muted">
            Từ +1 trở lên là khả năng cao, từ −1 đến dưới +1 là cân nhắc, dưới −1 là khả năng thấp. Đây là quy ước của
            công cụ, điểm chuẩn thật thay đổi mỗi năm.
          </p>
          <button
            type="button"
            onClick={() =>
              ask(`Với ${num(r.total)} điểm tổ hợp ${r.combo}, em nên chọn ngành nào?`, "Kết quả đối chiếu điểm")
            }
            className={`${TEXT_LINK} mt-3`}
          >
            Hỏi AI về kết quả này
          </button>
        </div>
      )}
    </section>
  );
}

// --- Trắc nghiệm sở thích ----------------------------------------------------------------------

const SCALE = ["0", "1", "2", "3", "4", "5"];

function InterestQuiz({ data, ask }: { data: ProgramsOut; ask: Ask }) {
  const quiz = useAdmissionInterest();
  const [answers, setAnswers] = useState<number[]>(() => data.questions.map(() => 3));
  const r: InterestOut | undefined = quiz.data;
  return (
    <section>
      <SectionTitle
        title="Trắc nghiệm sở thích"
        hint={`${data.questions.length} câu, chọn từ 0 (không thích) đến 5 (rất thích). Hệ thống so câu trả lời với đặc điểm từng ngành.`}
      />
      <ol className="mt-5">
        {data.questions.map((q, i) => (
          <li
            key={q.dimension}
            className="flex flex-col gap-x-10 gap-y-1 border-t border-line py-3 sm:flex-row sm:items-center sm:justify-between"
          >
            <span className="min-w-0 text-pretty sm:flex-1">{q.text}</span>
            <div role="radiogroup" aria-label={q.text} className="-ml-3.5 flex shrink-0 sm:ml-0">
              {SCALE.map((s, v) => (
                <button
                  key={s}
                  type="button"
                  role="radio"
                  aria-checked={answers[i] === v}
                  onClick={() => setAnswers((prev) => prev.map((x, j) => (j === i ? v : x)))}
                  className={`h-11 w-11 rounded-[4px] text-[14px] tabular-nums transition sm:h-9 sm:w-9 ${
                    answers[i] === v ? "bg-brand font-semibold text-white" : "text-ink-2 hover:bg-brand-soft"
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>
          </li>
        ))}
      </ol>
      <button
        type="button"
        disabled={quiz.isPending}
        onClick={() => quiz.mutate(answers)}
        className={`${BUTTON} mt-4 w-full sm:w-auto`}
      >
        Xem ngành phù hợp
      </button>
      {quiz.error && (
        <p className="mt-3 text-[14px] text-[#b4561f]">{extractApiErrorMessage(quiz.error, "Không tính được.")}</p>
      )}
      {r && (
        <div className="mt-8">
          <ol>
            {r.programs.map((p, i) => (
              <li key={p.code} className="pb-5">
                <div className="flex items-baseline justify-between gap-4">
                  <span className={i === 0 ? "text-[19px] font-semibold leading-[28px] text-ink" : "text-ink"}>
                    {p.title}
                  </span>
                  <span className={`tabular-nums text-ink ${i === 0 ? "text-[19px] font-semibold" : "font-medium"}`}>
                    {p.match}%
                  </span>
                </div>
                <div className="mt-2 h-[3px] bg-line">
                  <div className="h-full bg-brand" style={{ width: `${p.match}%` }} />
                </div>
                {p.reasons.length > 0 && (
                  <p className="mt-2 text-[14px] leading-[22px] text-muted">Hợp vì em thích {p.reasons.join(", ")}</p>
                )}
              </li>
            ))}
          </ol>
          <p className="mt-2 max-w-[72ch] text-[14px] leading-[22px] text-muted">
            {r.note}{" "}
            <Link to="/register" className={TEXT_LINK}>
              Tạo tài khoản
            </Link>{" "}
            rồi mở{" "}
            <Link to="/dinh-huong" className={TEXT_LINK}>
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
            className={`${TEXT_LINK} mt-3`}
          >
            Hỏi AI về ngành gợi ý
          </button>
        </div>
      )}
    </section>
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
        placeholder="Nhập câu hỏi của bạn"
        sourceLabel="tài liệu tuyển sinh"
        maxLength={500}
        fill
        plain
        className={expanded ? "rounded-[8px] px-5 py-5 sm:px-10 sm:py-8" : "xl:border-l xl:border-line xl:pl-8"}
        headerActions={
          <button
            type="button"
            onClick={onToggleExpand}
            title={expanded ? "Thu nhỏ khung chat (Esc)" : "Phóng to khung chat"}
            aria-label={expanded ? "Thu nhỏ" : "Phóng to"}
            className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-muted transition hover:bg-page hover:text-ink"
          >
            {expanded ? <IconMinimize size={18} /> : <IconMaximize size={18} />}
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
  const chatRef = useRef<HTMLDivElement>(null);
  const ask: Ask = (text, tag) => {
    setPrompt({ id: ++seq.current, text, tag });
    // Màn hình hẹp: khung chat nằm cuối trang, cuộn tới để thấy câu trả lời
    chatRef.current?.scrollIntoView({ block: "nearest" });
  };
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
    <div className="min-h-screen bg-white px-5 font-viet text-[15px] leading-[25px] text-ink-2 sm:px-10">
      <header className="mx-auto flex max-w-[1232px] items-center justify-between gap-3 py-5">
        <Link to="/tuyen-sinh" aria-label="luma" className="w-fit">
          <Logo />
        </Link>
        <nav className="flex items-center gap-3.5 text-[14px] font-medium sm:gap-7">
          {isAuthenticated ? (
            <Link to="/" className={BUTTON}>
              Vào trang học
            </Link>
          ) : (
            <>
              <Link to="/login" className="whitespace-nowrap py-2 text-ink-2 underline-offset-4 hover:underline">
                Đăng nhập
              </Link>
              <Link to="/register" className={BUTTON}>
                Tạo tài khoản
              </Link>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto grid max-w-[1232px] gap-x-[72px] gap-y-16 pb-24 pt-6 sm:pt-10 xl:grid-cols-[minmax(0,1fr)_400px]">
        <div className="min-w-0 space-y-16 sm:space-y-[72px]">
          <div>
            <h1 className="text-balance text-[30px] font-semibold leading-[40px] tracking-[-0.01em] text-ink sm:text-[40px] sm:leading-[50px]">
              Tư vấn tuyển sinh khoa CNTT
            </h1>
            <p className="mt-3.5 max-w-[60ch] text-[16px] leading-[27px] text-muted sm:text-[17px] sm:leading-[28px]">
              Xem các ngành, so điểm thi với điểm chuẩn các năm, làm trắc nghiệm sở thích và hỏi tư vấn viên AI. Không
              cần đăng nhập.
            </p>
          </div>

          {programs.isPending && <p className="text-muted">Đang tải dữ liệu tuyển sinh…</p>}
          {programs.error && (
            <p className="text-[#b4561f]">
              {extractApiErrorMessage(programs.error, "Không tải được dữ liệu tuyển sinh.")}{" "}
              <button type="button" onClick={() => void programs.refetch()} className={TEXT_LINK}>
                Tải lại
              </button>
            </p>
          )}
          {data && (
            <>
              <section>
                <SectionTitle
                  title="Ngành đào tạo"
                  hint={`Điểm chuẩn mẫu ${data.years[0]}–${data.years.at(-1)} theo từng phương thức xét tuyển.`}
                />
                <div className="mt-5">
                  {data.programs.map((p) => (
                    <ProgramRow key={p.code} p={p} data={data} ask={ask} />
                  ))}
                </div>
              </section>
              <ScoreChecker data={data} onChecked={(input, out) => setCheck({ input, out })} ask={ask} />
              <InterestQuiz data={data} ask={ask} />
            </>
          )}
        </div>
        <div
          ref={chatRef}
          className={`relative h-[640px] min-w-0 xl:sticky xl:top-8 xl:h-[calc(100vh-9.5rem)] xl:self-start ${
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
