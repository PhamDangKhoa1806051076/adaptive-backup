import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import type { TrackAdviceOut, TrackMatrixOut, TrackNode } from "../api/types";
import { IconMessage, IconRefresh, IconSend, Sparkle } from "./Icons";
import { IMPORTANCE_LABEL, READINESS_LABEL, RING_LABEL, percent, shortName } from "./trackMeta";

export interface ChatPromptRequest {
  id: number;
  text: string;
}

interface ChatMessage {
  id: string;
  role: "assistant" | "user";
  content: string;
  contextTag?: string;
}

/**
 * Phản hồi mẫu dùng dữ liệu thật từ ma trận & bản phân tích bên trái (chỉ dùng cho bước duyệt
 * giao diện; bước nối backend sẽ thay hàm này bằng POST /tracks/chat).
 */
function buildPreviewReply(
  question: string,
  matrix: TrackMatrixOut,
  advice: TrackAdviceOut | undefined,
  selected: TrackNode | null
): string {
  const q = question.toLocaleLowerCase("vi");
  const mentioned = matrix.nodes.find(
    (n) =>
      q.includes(n.subject_code.toLocaleLowerCase("vi")) ||
      q.includes(shortName(n).toLocaleLowerCase("vi"))
  );
  const target = mentioned ?? selected ?? matrix.nodes[0] ?? null;

  if (q.includes("cảnh báo") || q.includes("khắc phục") || q.includes("yếu") || q.includes("đoán")) {
    if (advice && advice.warnings.length > 0) {
      return (
        `Dựa trên bản phân tích bên trái, hiện có ${advice.warnings.length} điểm cần chú ý:\n` +
        advice.warnings.map((w) => `• ${w}`).join("\n") +
        `\n\nGợi ý thực hành ngay: chia mỗi phiên luyện tập còn 5–10 câu, đọc kỹ lời giải từng phương án sai và hoàn thành vững môn nền trước khi chuyển môn kế tiếp.`
      );
    }
    return `Hiện tại hướng ${matrix.track.title} chưa có cảnh báo rủi ro nổi bật nào. Bạn cứ duy trì nhịp học đều ở các môn Vòng 1 và theo dõi bảng Năng lực sau mỗi phiên làm bài.`;
  }

  if (q.includes("vì sao") || q.includes("ưu tiên") || q.includes("học trước") || q.includes("bắt đầu")) {
    const first = advice?.focus_now[0];
    if (first && !mentioned) {
      return (
        `Trên hướng ${matrix.track.title}, hệ thống đang đặt ${first.subject_code} lên ưu tiên số 1 vì: ${first.why}\n\n` +
        `Bạn có thể bấm trực tiếp vào thẻ ${first.subject_code} trên bản đồ rồi chọn "Vào học môn này" hoặc "Lộ trình tuần" để bắt đầu ngay.`
      );
    }
    if (target) {
      const unlocks = target.unlocks.map((u) => u.subject_code).join(", ");
      return (
        `${target.subject_code} (${shortName(target)}) hiện ở ${RING_LABEL[target.ring]} (${IMPORTANCE_LABEL[target.importance]}, tương đồng vector ${percent(target.vector_similarity)}, nắm vững ${percent(target.mastery_ratio)}).\n` +
        `• Lý do trong ngành: ${target.reason}\n` +
        (unlocks ? `• Khi vững môn này (≥ 70%) sẽ mở khóa: ${unlocks}.` : "• Đây là môn đích không chặn môn phía sau.")
      );
    }
  }

  if (q.includes("tiên quyết") || q.includes("cần gì") || q.includes("chuẩn bị")) {
    if (target) {
      if (target.missing_prerequisites.length > 0) {
        const miss = target.missing_prerequisites
          .map((m) => `${m.subject_code} (${shortName(m)})`)
          .join(", ");
        return (
          `Để học tốt ${target.subject_code} (${shortName(target)}), bạn còn thiếu môn tiên quyết: ${miss}.\n` +
          `Nếu bạn đã học qua kiến thức nền từ trước, có thể chọn ${target.missing_prerequisites[0].subject_code} trên bản đồ và bấm "Đánh dấu đã nắm nền tảng" để mở khóa ngay.`
        );
      }
      return `${target.subject_code} (${shortName(target)}) đã đủ điều kiện tiên quyết (${READINESS_LABEL[target.readiness]}). Bạn có thể vào học bài giảng và làm bài tập ngay hôm nay.`;
    }
  }

  if (q.includes("bỏ qua") || q.includes("chưa cần") || q.includes("vòng 3") || q.includes("xa")) {
    return (
      advice?.can_defer ??
      `Các môn nằm ở Vòng 3 có độ liên quan thấp hơn với mục tiêu ${matrix.track.title}, bạn nên tập trung dứt điểm Vòng 1 trước để tránh học dàn trải.`
    );
  }

  if (target) {
    const missing = target.missing_prerequisites.map((m) => m.subject_code).join(", ");
    return (
      `Về môn ${target.subject_code} (${shortName(target)}) trong mục tiêu ${matrix.track.title}:\n` +
      `• Trạng thái: ${RING_LABEL[target.ring]} · ${READINESS_LABEL[target.readiness]} (${percent(target.mastery_ratio)} vững, ${target.completed_lessons}/${target.total_lessons} bài).\n` +
      `• Vai trò: ${target.reason}\n` +
      (missing
        ? `• Cần hoàn thành trước: ${missing}.`
        : `• Bước gợi ý: mở bài học đầu tiên hoặc lập Lộ trình tuần cho ${target.subject_code} để bám sát từng ngày.`)
    );
  }

  return `Mình đang bám sát bản phân tích của hướng ${matrix.track.title}. Bạn có thể hỏi cụ thể tên mã môn (vd CMP1074, COS135, CMP175), hỏi về cảnh báo hoặc cách sắp xếp thời gian học nhé!`;
}

function makeWelcome(matrix: TrackMatrixOut, advice: TrackAdviceOut | undefined): ChatMessage {
  const headline = advice?.headline
    ? `Theo bản phân tích bên trái: "${advice.headline}"`
    : `Mình đã nắm cấu trúc 8 môn của mục tiêu ${matrix.track.title}.`;
  return {
    id: "welcome",
    role: "assistant",
    content: `${headline}\n\nBạn muốn hỏi sâu thêm về môn nào, cách xử lý cảnh báo hay lộ trình học tiếp theo cứ nhắn trực tiếp ở đây nhé.`,
  };
}

export function TrackAdvisorChat({
  matrix,
  advice,
  selected,
  externalPrompt,
}: {
  matrix: TrackMatrixOut;
  advice: TrackAdviceOut | undefined;
  selected: TrackNode | null;
  externalPrompt: ChatPromptRequest | null;
}) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => [makeWelcome(matrix, advice)]);
  const [input, setInput] = useState("");
  const [typing, setTyping] = useState(false);
  const lastPromptId = useRef<number>(0);
  const seqRef = useRef<number>(1);
  const listRef = useRef<HTMLDivElement>(null);
  const timerRef = useRef<number | null>(null);

  const quickPrompts = useMemo(() => {
    const list: string[] = [];
    const firstFocus = advice?.focus_now[0];
    if (firstFocus) {
      list.push(`Vì sao nên ưu tiên ${firstFocus.subject_code} trước?`);
    }
    if (advice && advice.warnings.length > 0) {
      list.push("Cách khắc phục các cảnh báo bên trái?");
    }
    if (selected) {
      list.push(`Học ${selected.subject_code} cần chuẩn bị tiên quyết gì?`);
    }
    list.push("Những môn vòng ngoài có thể để sau không?");
    return list.slice(0, 3);
  }, [advice, selected]);

  const sendMessage = (rawText: string, tag?: string) => {
    const text = rawText.trim();
    if (!text || typing) return;
    const seq = ++seqRef.current;
    const userMsg: ChatMessage = {
      id: `u-${seq}`,
      role: "user",
      content: text,
      contextTag: tag,
    };
    setMessages((prev) => [...prev, userMsg]);
    setInput("");
    setTyping(true);
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      const reply = buildPreviewReply(text, matrix, advice, selected);
      setMessages((prev) => [
        ...prev,
        {
          id: `a-${seq}`,
          role: "assistant",
          content: reply,
        },
      ]);
      setTyping(false);
    }, 360);
  };

  useEffect(() => {
    return () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    };
  }, []);

  // Nhận câu hỏi chuyển tiếp từ khung Cố vấn bên trái
  useEffect(() => {
    if (!externalPrompt || externalPrompt.id === lastPromptId.current) return;
    lastPromptId.current = externalPrompt.id;
    const tag = `Từ mục Cố vấn · ${matrix.track.title}`;
    const userMsg: ChatMessage = {
      id: `ext-u-${externalPrompt.id}`,
      role: "user",
      content: externalPrompt.text,
      contextTag: tag,
    };
    const frame = window.requestAnimationFrame(() => {
      setMessages((prev) => [...prev, userMsg]);
      setTyping(true);
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        const reply = buildPreviewReply(externalPrompt.text, matrix, advice, selected);
        setMessages((prev) => [
          ...prev,
          { id: `ext-a-${externalPrompt.id}`, role: "assistant", content: reply },
        ]);
        setTyping(false);
      }, 360);
    });
    return () => window.cancelAnimationFrame(frame);
  }, [externalPrompt, matrix, advice, selected]);

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages, typing]);

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    sendMessage(input);
  };

  const resetChat = () => {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    setTyping(false);
    setMessages([makeWelcome(matrix, advice)]);
  };

  return (
    <section className="liquid-glass-card flex h-full flex-col rounded-[24px] px-5 py-5 sm:px-6">
      {/* Đầu khung chat */}
      <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-brand-soft text-brand">
            <Sparkle size={18} />
          </span>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-[16px] font-semibold text-ink">Hỏi đáp tiếp với Trợ lý AI</h2>
              <span className="rounded-full border border-brand/20 bg-brand-soft/80 px-2.5 py-0.5 text-[11px] font-medium text-brand-ink">
                AI · Mô phỏng
              </span>
            </div>
            <p className="mt-0.5 truncate text-[12px] text-muted">
              Đang bám ngữ cảnh: <span className="font-medium text-ink-2">{matrix.track.title}</span>
              {selected ? ` · ${selected.subject_code}` : ""}
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={resetChat}
          title="Bắt đầu cuộc trò chuyện mới"
          className="inline-flex h-[32px] items-center gap-1.5 rounded-full border border-line bg-white px-3 text-[12px] text-muted transition hover:bg-page hover:text-ink"
        >
          <IconRefresh size={13} />
          Làm mới
        </button>
      </div>

      {/* Luồng tin nhắn */}
      <div
        ref={listRef}
        className="mt-4 flex-1 space-y-3 overflow-y-auto pr-1"
        style={{ minHeight: "260px", maxHeight: "390px" }}
      >
        {messages.map((m) => (
          <div
            key={m.id}
            className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
          >
            {m.contextTag && (
              <span className="mb-1 inline-flex items-center gap-1 text-[11px] text-brand-ink">
                <IconMessage size={11} />
                {m.contextTag}
              </span>
            )}
            <div
              className={`max-w-[88%] whitespace-pre-line rounded-[18px] px-4 py-3 text-[13px] leading-relaxed ${
                m.role === "user"
                  ? "liquid-glass-thumb rounded-br-[6px] text-white"
                  : "liquid-glass-surface rounded-bl-[6px] text-ink-2"
              }`}
            >
              {m.content}
            </div>
          </div>
        ))}
        {typing && (
          <div className="flex items-start">
            <div className="inline-flex items-center gap-1.5 rounded-[18px] rounded-bl-[6px] bg-page px-4 py-3 text-[12px] text-muted">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-brand" />
              <span className="ml-1">AI đang suy nghĩ…</span>
            </div>
          </div>
        )}
      </div>

      {/* Gợi ý hỏi nhanh bám theo bản phân tích bên trái */}
      <div className="mt-3 flex flex-wrap gap-1.5 border-t border-line pt-3">
        {quickPrompts.map((prompt) => (
          <button
            key={prompt}
            type="button"
            disabled={typing}
            onClick={() => sendMessage(prompt)}
            className="rounded-full border border-line bg-white px-3 py-1.5 text-[12px] text-ink-2 transition hover:border-brand/40 hover:bg-brand-soft hover:text-brand-ink disabled:opacity-50"
          >
            {prompt}
          </button>
        ))}
      </div>

      {/* Ô nhập câu hỏi */}
      <form onSubmit={handleSubmit} className="mt-3 flex items-center gap-2">
        <input
          type="text"
          value={input}
          onChange={(e) => setInput(e.target.value)}
          placeholder={`Hỏi thêm về ${matrix.track.title}, môn ${selected?.subject_code ?? "nào đó"} hoặc cảnh báo bên trái…`}
          aria-label="Nhập câu hỏi cho trợ lý AI"
          className="liquid-glass-input h-[44px] min-w-0 flex-1 rounded-full px-4 text-[13px] text-ink placeholder:text-faint"
        />
        <button
          type="submit"
          disabled={!input.trim() || typing}
          aria-label="Gửi câu hỏi"
          className="inline-flex h-[44px] w-[44px] shrink-0 items-center justify-center rounded-full bg-ink text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/40"
        >
          <IconSend size={16} />
        </button>
      </form>
    </section>
  );
}
