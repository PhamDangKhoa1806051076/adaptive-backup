import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import ReactMarkdown from "react-markdown";
import { Link } from "react-router-dom";
import remarkGfm from "remark-gfm";
import type { TutorCitation } from "../api/tutor";
import type { ChatItem } from "../hooks/useTutorChat";
import { IconMessage, IconRefresh, IconSend, IconUsers, Sparkle } from "./Icons";

function Citations({
  citations,
  currentLessonId,
  plain = false,
}: {
  citations: TutorCitation[];
  currentLessonId?: number;
  plain?: boolean;
}) {
  const shown = citations.filter((c) => c.cited);
  if (shown.length === 0) return null;
  return (
    <div className={`mt-2 flex min-w-0 ${plain ? "flex-col gap-0.5" : "flex-wrap gap-1.5"}`}>
      {shown.map((c) => {
        const label = (
          <>
            <span className="font-semibold">[{c.n}]</span> {c.label}
          </>
        );
        const cls = plain
          ? "block max-w-full text-[13px] leading-[20px] text-muted"
          : "inline-block max-w-full truncate rounded-full border border-line bg-white/80 px-2.5 py-1 text-[11px] text-muted";
        return c.lesson_id && c.lesson_id !== currentLessonId ? (
          <Link
            key={c.n}
            to={`/bai-hoc/${c.lesson_id}`}
            title={c.label}
            className={`${cls} transition hover:border-brand/40 hover:text-brand-ink`}
          >
            {label}
          </Link>
        ) : (
          <span key={c.n} title={c.label} className={cls}>
            {label}
          </span>
        );
      })}
    </div>
  );
}

function Bubble({
  item,
  currentLessonId,
  sourceLabel = "nội dung khóa học",
  wide = false,
  showTopic = false,
  plain = false,
  onEscalate,
}: {
  item: ChatItem;
  currentLessonId?: number;
  sourceLabel?: string;
  /** Câu trả lời của AI chiếm hết bề ngang khung (khung hẹp, câu trả lời dài) */
  wide?: boolean;
  /** Hiện nhãn chủ đề máy chủ gán cho câu hỏi (trang tư vấn) */
  showTopic?: boolean;
  /** Kiểu phẳng: có tên người trả lời, câu hỏi nền tím, câu trả lời nền trắng */
  plain?: boolean;
  onEscalate?: () => void;
}) {
  const mine = item.role === "learner";
  const crisis = !mine && item.triage?.crisis;
  return (
    <div className={`flex flex-col ${mine ? "items-end" : "items-start"}`}>
      {!mine && plain && (
        <span className="mb-1.5 inline-flex items-center gap-1.5 text-[14px] font-semibold leading-[22px] text-brand-ink">
          <Sparkle size={14} /> Tư vấn viên AI
        </span>
      )}
      {!mine && showTopic && item.triage && (
        <span
          title="Chủ đề hệ thống nhận ra từ câu hỏi"
          className={
            plain
              ? `mb-1 text-[13px] leading-[20px] ${crisis ? "font-medium text-warn" : "text-muted"}`
              : `mb-1 rounded-full px-2 py-0.5 text-[10.5px] font-medium ${
                  crisis ? "bg-[#FBF0E9] text-warn" : "bg-brand-soft text-brand-ink"
                }`
          }
        >
          {crisis ? "Cần hỗ trợ ngay" : `Chủ đề: ${item.triage.label}`}
        </span>
      )}
      {item.contextTag && (
        <span className={`mb-1 inline-flex items-center gap-1 text-brand-ink ${plain ? "text-[13px]" : "text-[11px]"}`}>
          <IconMessage size={11} />
          {item.contextTag}
        </span>
      )}
      <div
        className={`min-w-0 ${wide && !mine ? "max-w-full" : "max-w-[88%]"} break-words ${
          plain
            ? `rounded-[6px] text-[15px] leading-[25px] ${
                mine ? "whitespace-pre-line bg-brand-ink px-3.5 py-2 text-white" : "w-full bg-white px-4 py-3 text-ink"
              }`
            : `rounded-[18px] px-4 py-3 text-[13px] leading-relaxed ${crisis ? "ring-1 ring-warn/50 " : ""}${
                mine
                  ? "liquid-glass-thumb whitespace-pre-line rounded-br-[6px] text-white"
                  : "liquid-glass-surface rounded-bl-[6px] text-ink-2"
              }`
        }`}
      >
        {mine ? (
          item.content
        ) : item.content ? (
          <div
            className={`prose prose-sm max-w-none ${
              plain ? "text-[15px] leading-[25px] text-ink [&>:first-child]:mt-0 [&>:last-child]:mb-0" : "text-[13px] text-ink-2"
            } prose-p:my-1.5 prose-ul:my-1.5 prose-ol:my-1.5 prose-li:my-0.5 prose-pre:my-2 prose-pre:text-[12px] prose-code:before:content-none prose-code:after:content-none`}
          >
            <ReactMarkdown remarkPlugins={[remarkGfm]}>{item.content}</ReactMarkdown>
          </div>
        ) : item.streaming ? (
          <span className="inline-flex items-center gap-1.5 text-[12px] text-muted">
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.2s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.1s]" />
            <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
            <span className="ml-1">Đang tìm trong {sourceLabel}…</span>
          </span>
        ) : null}
        {item.streaming && item.content && (
          <span className="ml-0.5 inline-block h-3.5 w-1.5 animate-pulse rounded-sm bg-brand/60 align-middle" />
        )}
        {item.error && <p className="mt-1 text-[12px] text-warn">{item.error}</p>}
        {!mine && <Citations citations={item.citations} currentLessonId={currentLessonId} plain={plain} />}
        {item.flags && item.flags.length > 0 && (
          <p
            className={
              plain
                ? "mt-2 text-[13px] leading-[20px] text-warn"
                : "mt-2 rounded-[10px] bg-[#FBF0E9] px-2.5 py-1.5 text-[11px] text-warn"
            }
          >
            Lưu ý khi đọc câu trả lời này: {item.flags.join(" ")}
          </p>
        )}
        {crisis && onEscalate && !item.streaming && (
          <button
            type="button"
            onClick={onEscalate}
            className={`mt-3 inline-flex items-center gap-1.5 bg-warn px-3.5 font-medium text-white transition hover:brightness-95 ${
              plain ? "rounded-[6px] py-2 text-[14px]" : "rounded-full py-1.5 text-[12px]"
            }`}
          >
            <IconUsers size={13} /> Nhờ cán bộ hỗ trợ
          </button>
        )}
      </div>
    </div>
  );
}

/** Khung trò chuyện với gia sư AI dùng chung cho trang bài học và trang Định hướng. */
export function TutorChatPanel({
  title,
  subtitle,
  aiMode,
  items,
  loading,
  busy,
  welcome,
  quickPrompts,
  placeholder,
  onSend,
  onReset,
  currentLessonId,
  sourceLabel = "nội dung khóa học",
  maxHeight = 390,
  fill = false,
  headerActions,
  maxLength = 1000,
  showTopic = false,
  onEscalate,
  plain = false,
  className = "",
}: {
  title: string;
  subtitle: ReactNode;
  aiMode: "fake" | "ollama" | null;
  items: ChatItem[];
  loading: boolean;
  busy: boolean;
  welcome: string;
  quickPrompts: string[];
  placeholder: string;
  onSend: (text: string) => void;
  onReset: () => void;
  currentLessonId?: number;
  /** Nguồn câu trả lời, vd "quy chế học vụ" (mặc định nội dung khóa học) */
  sourceLabel?: string;
  maxHeight?: number;
  /** Khung lấp đầy chiều cao của phần tử cha (cha phải có chiều cao cố định): danh sách tin nhắn
   * co giãn theo đó, ô nhập luôn nằm trong tầm nhìn, tiêu đề và gợi ý gọn lại. */
  fill?: boolean;
  /** Nút thêm ở đầu khung, cạnh nút "Cuộc trò chuyện mới" (vd nút Phóng to) */
  headerActions?: ReactNode;
  /** Số ký tự tối đa của một câu hỏi */
  maxLength?: number;
  /** Hiện nhãn chủ đề (học vụ, tài chính…) trên câu trả lời */
  showTopic?: boolean;
  /** Có thì hiện nút "Nhờ cán bộ hỗ trợ" (dưới ô nhập và trong câu trả lời khi cần hỗ trợ ngay) */
  onEscalate?: () => void;
  /** Kiểu phẳng: đầu khung tím đặc, nền tím nhạt, không hiệu ứng kính và viên thuốc, chữ to hơn (trang tuyển sinh) */
  plain?: boolean;
  className?: string;
}) {
  const [input, setInput] = useState("");
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [items]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!input.trim() || busy) return;
    onSend(input);
    setInput("");
  };

  return (
    <section
      className={`flex h-full min-w-0 flex-col ${
        plain ? "overflow-hidden rounded-[8px] bg-[#efebfc]" : "liquid-glass-card rounded-[24px] px-5 py-5 sm:px-6"
      } ${className}`}
    >
      <div
        className={`flex items-start justify-between gap-3 ${
          plain ? "bg-brand-ink px-5 py-4 text-white" : `border-b border-line ${fill ? "pb-3" : "flex-wrap pb-4"}`
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          {!plain && (
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-brand-soft text-brand">
              <Sparkle size={18} />
            </span>
          )}
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className={`font-semibold ${plain ? "text-[19px] leading-[28px]" : "text-[16px] text-ink"}`}>{title}</h2>
              {aiMode && !(plain && aiMode === "ollama") && (
                <span
                  title={
                    aiMode === "fake"
                      ? "Máy chủ đang dùng AI giả (AI_PROVIDER=fake): câu trả lời ghép từ đoạn trích tìm được"
                      : `Trả lời bằng model ngôn ngữ chạy trên máy chủ, dựa trên ${sourceLabel}`
                  }
                  className={
                    plain
                      ? "text-[14px]"
                      : "rounded-full border border-brand/20 bg-brand-soft/80 px-2.5 py-0.5 text-[11px] font-medium text-brand-ink"
                  }
                >
                  {aiMode === "fake" ? "AI · Thử nghiệm" : `AI · Theo ${sourceLabel}`}
                </span>
              )}
            </div>
            <p className={`mt-0.5 ${plain ? "text-[14px] leading-[22px] text-white/85" : "truncate text-[12px] text-muted"}`}>{subtitle}</p>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          {headerActions}
          <button
            type="button"
            onClick={onReset}
            disabled={items.length === 0}
            title="Xóa lịch sử và bắt đầu cuộc trò chuyện mới"
            aria-label="Cuộc trò chuyện mới"
            className={
              plain
                ? "inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-[6px] text-white transition hover:bg-white/15 focus-visible:outline-white disabled:opacity-50"
                : `inline-flex h-[32px] shrink-0 items-center justify-center gap-1.5 rounded-full border border-line bg-white text-[12px] text-muted transition hover:bg-page hover:text-ink disabled:opacity-50 ${
                    fill ? "w-[32px]" : "px-3"
                  }`
            }
          >
            <IconRefresh size={plain ? 18 : 13} />
            {!fill && "Cuộc trò chuyện mới"}
          </button>
        </div>
      </div>

      <div
        ref={listRef}
        className={`flex-1 overflow-y-auto overscroll-contain ${plain ? "px-5 py-5" : "mt-4 pr-1"} ${
          fill ? `min-h-0 [scrollbar-width:thin] ${plain ? "space-y-6" : "space-y-4"}` : "space-y-3"
        }`}
        style={fill ? undefined : { minHeight: "260px", maxHeight: `${maxHeight}px` }}
      >
        <Bubble
          item={{ key: "welcome", role: "assistant", content: welcome, citations: [] }}
          wide={fill}
          plain={plain}
        />
        {loading ? (
          <p className="text-center text-[12px] text-faint">Đang tải lịch sử trò chuyện…</p>
        ) : (
          items.map((m) => (
            <Bubble
              key={m.key}
              item={m}
              currentLessonId={currentLessonId}
              sourceLabel={sourceLabel}
              wide={fill}
              showTopic={showTopic}
              plain={plain}
              onEscalate={onEscalate}
            />
          ))
        )}
      </div>

      {quickPrompts.length > 0 && (
        <div
          className={
            plain
              ? "flex flex-col items-start border-t border-brand-bar px-5 pt-3"
              : `mt-3 flex gap-1.5 border-t border-line pt-3 ${
                  fill
                    ? "overflow-x-auto pr-6 [mask-image:linear-gradient(to_right,black_85%,transparent)] [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
                    : "flex-wrap"
                }`
          }
        >
          {quickPrompts.map((prompt) => (
            <button
              key={prompt}
              type="button"
              disabled={busy}
              onClick={() => onSend(prompt)}
              title={prompt}
              className={
                plain
                  ? "py-1 text-left text-[14px] font-medium leading-[22px] text-brand-ink underline-offset-4 hover:underline disabled:opacity-50"
                  : `rounded-full border border-line bg-white px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-ink disabled:opacity-50 ${
                      fill ? "shrink-0 whitespace-nowrap" : ""
                    }`
              }
            >
              {prompt}
            </button>
          ))}
        </div>
      )}

      <form onSubmit={submit} className={`mt-3 flex items-center gap-2 ${plain ? "px-5" : ""}`}>
        <input
          type="text"
          value={input}
          maxLength={maxLength}
          onChange={(e) => setInput(e.target.value)}
          placeholder={placeholder}
          aria-label="Nhập câu hỏi cho gia sư AI"
          className={
            plain
              ? "h-[44px] min-w-0 flex-1 rounded-[6px] border border-[#8b8796] bg-white px-3.5 text-[16px] text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
              : "liquid-glass-input h-[44px] min-w-0 flex-1 rounded-full px-4 text-[13px] text-ink placeholder:text-faint"
          }
        />
        <button
          type="submit"
          disabled={!input.trim() || busy}
          aria-label="Gửi câu hỏi"
          className={`inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center text-white transition disabled:cursor-not-allowed ${
            plain
              ? "rounded-[6px] bg-brand-ink hover:bg-brand-deep disabled:bg-brand-ink/45"
              : "rounded-full bg-ink hover:bg-black disabled:bg-ink/40"
          }`}
        >
          <IconSend size={16} />
        </button>
      </form>
      {onEscalate && (
        <button
          type="button"
          onClick={onEscalate}
          title="Gửi câu hỏi cho cán bộ của khoa (người thật) để được liên hệ lại"
          className={`inline-flex items-center gap-1.5 text-muted transition hover:text-brand-ink ${
            plain ? "mt-3 self-start px-5 pb-4 text-left text-[14px] leading-[22px]" : "mt-2 self-center text-[11.5px]"
          }`}
        >
          {!plain && <IconUsers size={12} />}
          Cần người thật tư vấn? <span className="font-medium text-brand-ink underline-offset-2 hover:underline">Nhờ cán bộ hỗ trợ</span>
        </button>
      )}
    </section>
  );
}
