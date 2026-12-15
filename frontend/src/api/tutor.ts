import { apiClient, getAccessToken } from "./client";

/** Phạm vi hội thoại: theo bài (trang bài học), theo mục tiêu (trang Định hướng) hoặc cố vấn
 * học vụ (trang Tư vấn). */
export type TutorScope =
  | { scope: "lesson"; lesson_id: number }
  | { scope: "track"; track_code?: string | null }
  | { scope: "advising" };

export interface TutorCitation {
  n: number;
  chunk_id: number;
  label: string;
  source_type: "lesson" | "explanation" | "note" | "regulation" | "admission";
  lesson_id: number | null;
  course_id: number | null;
  cited: boolean;
}

/** Bộ phân loại của máy chủ: chủ đề câu hỏi và cờ dấu hiệu khủng hoảng */
export interface Triage {
  topic: "hoc_vu" | "tai_chinh" | "tuyen_sinh" | "tam_ly" | "khac";
  label: string;
  crisis: boolean;
}

export interface TutorMessageOut {
  id: number;
  role: "learner" | "assistant";
  content: string;
  citations: TutorCitation[];
  created_at: string;
}

export interface TutorHistoryOut {
  scope: "lesson" | "track" | "advising";
  title: string;
  track_code: string | null;
  ai_mode: "fake" | "ollama";
  messages: TutorMessageOut[];
}

function scopeParams(s: TutorScope) {
  if (s.scope === "lesson") return { scope: "lesson", lesson_id: s.lesson_id };
  if (s.scope === "advising") return { scope: "advising" };
  return { scope: "track", ...(s.track_code ? { track_code: s.track_code } : {}) };
}

export async function getTutorHistory(s: TutorScope): Promise<TutorHistoryOut> {
  return (await apiClient.get<TutorHistoryOut>("/tutor/messages", { params: scopeParams(s) }))
    .data;
}

export async function clearTutorHistory(s: TutorScope): Promise<void> {
  await apiClient.delete("/tutor/messages", { params: scopeParams(s) });
}

export interface StreamHandlers {
  onMeta?: (data: { question_id: number | null; sources: TutorCitation[]; triage?: Triage }) => void;
  onDelta: (text: string) => void;
  /** text: bản câu trả lời đã được máy chủ sửa (nếu có), thay cho phần chữ đã stream */
  onDone: (data: {
    message_id: number | null;
    citations: TutorCitation[];
    flags: string[];
    text?: string;
    triage?: Triage;
  }) => void;
}

/**
 * Hỏi gia sư; câu trả lời về dạng Server-Sent Events. Dùng fetch (không phải EventSource) vì cần
 * POST và gửi kèm token. Lỗi mạng / lỗi model ném Error với thông báo tiếng Việt.
 */
export async function streamTutorChat(
  s: TutorScope,
  message: string,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  await streamSse("/tutor/chat", { ...scopeParams(s), message }, handlers, signal);
}

/** POST rồi đọc câu trả lời dạng Server-Sent Events (meta, delta, done | error). */
export async function streamSse(
  path: string,
  body: unknown,
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  const token = getAccessToken();
  const res = await fetch(`${apiClient.defaults.baseURL}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "text/event-stream",
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok || !res.body) {
    let detail = "Không gửi được câu hỏi, bạn thử lại nhé.";
    try {
      const body = await res.json();
      if (typeof body?.detail === "string") detail = body.detail;
    } catch {
      // giữ thông báo mặc định
    }
    throw new Error(detail);
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let finished = false;
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    let cut: number;
    while ((cut = buffer.indexOf("\n\n")) >= 0) {
      const block = buffer.slice(0, cut);
      buffer = buffer.slice(cut + 2);
      let event = "message";
      let data = "";
      for (const line of block.split("\n")) {
        if (line.startsWith("event: ")) event = line.slice(7);
        else if (line.startsWith("data: ")) data += line.slice(6);
      }
      if (!data) continue;
      const payload = JSON.parse(data);
      if (event === "meta") handlers.onMeta?.(payload);
      else if (event === "delta") handlers.onDelta(payload.text);
      else if (event === "done") {
        finished = true;
        handlers.onDone(payload);
      } else if (event === "error") {
        throw new Error(payload.detail ?? "Gia sư AI đang bận, bạn thử lại sau nhé.");
      }
    }
  }
  if (!finished) throw new Error("Mất kết nối giữa chừng, câu trả lời chưa đầy đủ.");
}
