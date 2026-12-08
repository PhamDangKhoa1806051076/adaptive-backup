import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  clearTutorHistory,
  getTutorHistory,
  streamTutorChat,
  type Triage,
  type TutorCitation,
  type TutorScope,
} from "../api/tutor";

export interface ChatItem {
  key: string;
  role: "learner" | "assistant";
  content: string;
  citations: TutorCitation[];
  flags?: string[];
  /** Chủ đề máy chủ gán cho câu hỏi (chỉ có ở câu trả lời trong phiên này) */
  triage?: Triage;
  contextTag?: string;
  streaming?: boolean;
  error?: string;
}

function scopeKey(s: TutorScope): string {
  if (s.scope === "lesson") return `lesson:${s.lesson_id}`;
  if (s.scope === "advising") return "advising";
  return `track:${s.track_code ?? ""}`;
}

/** Hội thoại với gia sư AI: nạp lịch sử từ server, gửi câu hỏi và hiện câu trả lời từng chữ. */
export function useTutorChat(scope: TutorScope) {
  const key = scopeKey(scope);
  const scopeRef = useRef(scope);
  useEffect(() => {
    scopeRef.current = scope;
  });
  // Lịch sử gắn với phạm vi đã nạp: đổi bài / mục tiêu thì coi như đang nạp lại
  const [loaded, setLoaded] = useState<{ key: string; items: ChatItem[] } | null>(null);
  const loading = loaded?.key !== key;
  const items = useMemo(() => (loaded && loaded.key === key ? loaded.items : []), [loaded, key]);
  const setItems = useCallback(
    (fn: (prev: ChatItem[]) => ChatItem[]) =>
      setLoaded((prev) => (prev ? { ...prev, items: fn(prev.items) } : prev)),
    []
  );
  const [aiMode, setAiMode] = useState<"fake" | "ollama" | null>(null);
  const [busy, setBusy] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const seq = useRef(0);

  useEffect(() => {
    let alive = true;
    getTutorHistory(scopeRef.current)
      .then((h) => {
        if (!alive) return;
        setAiMode(h.ai_mode);
        setLoaded({
          key,
          items: h.messages.map((m) => ({
            key: `m-${m.id}`,
            role: m.role,
            content: m.content,
            citations: m.citations,
          })),
        });
      })
      .catch(() => alive && setLoaded({ key, items: [] }));
    return () => {
      alive = false;
      abortRef.current?.abort();
    };
  }, [key]);

  const send = useCallback(
    async (raw: string, contextTag?: string) => {
      const text = raw.trim();
      if (!text || busy || loading) return;
      const n = ++seq.current;
      const answerKey = `a-${n}`;
      setItems((prev) => [
        ...prev,
        { key: `q-${n}`, role: "learner", content: text, citations: [], contextTag },
        { key: answerKey, role: "assistant", content: "", citations: [], streaming: true },
      ]);
      setBusy(true);
      const ctrl = new AbortController();
      abortRef.current = ctrl;
      const patch = (fn: (it: ChatItem) => ChatItem) =>
        setItems((prev) => prev.map((it) => (it.key === answerKey ? fn(it) : it)));
      try {
        await streamTutorChat(
          scopeRef.current,
          text,
          {
            onMeta: (m) => patch((it) => ({ ...it, triage: m.triage })),
            onDelta: (piece) => patch((it) => ({ ...it, content: it.content + piece })),
            onDone: (d) =>
              patch((it) => ({
                ...it,
                content: (d.text ?? it.content).trim(),
                citations: d.citations,
                flags: d.flags,
                streaming: false,
              })),
          },
          ctrl.signal
        );
      } catch (e) {
        if (ctrl.signal.aborted) return;
        const msg = e instanceof Error ? e.message : "Có lỗi khi hỏi gia sư.";
        patch((it) => ({ ...it, streaming: false, error: msg }));
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null;
        setBusy(false);
      }
    },
    [busy, loading, setItems]
  );

  const reset = useCallback(async () => {
    abortRef.current?.abort();
    setBusy(false);
    setItems(() => []);
    try {
      await clearTutorHistory(scopeRef.current);
    } catch {
      // lịch sử cũ còn trên server thì lần sau vẫn hiện lại, không ảnh hưởng hỏi tiếp
    }
  }, [setItems]);

  return { items, loading, busy, aiMode, send, reset };
}
