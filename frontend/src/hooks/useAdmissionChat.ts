import { useCallback, useEffect, useRef, useState } from "react";
import { streamAdmissionChat, type CheckIn } from "../api/admissions";
import type { ChatItem } from "./useTutorChat";

const HISTORY = 6; // số tin gần nhất gửi kèm (server không lưu lịch sử của khách)

/** Hội thoại với tư vấn viên tuyển sinh AI: không đăng nhập, lịch sử chỉ nằm trên trang. */
export function useAdmissionChat(check: CheckIn | null) {
  const [items, setItems] = useState<ChatItem[]>([]);
  const [busy, setBusy] = useState(false);
  const itemsRef = useRef(items);
  const checkRef = useRef(check);
  useEffect(() => {
    itemsRef.current = items;
    checkRef.current = check;
  });
  const abortRef = useRef<AbortController | null>(null);
  const seq = useRef(0);

  useEffect(() => () => abortRef.current?.abort(), []);

  const send = useCallback(
    async (raw: string, contextTag?: string) => {
      const text = raw.trim();
      if (!text || busy) return;
      const history = itemsRef.current
        .filter((it) => !it.streaming && !it.error && it.content.trim())
        .slice(-HISTORY)
        .map((it) => ({
          role: it.role === "learner" ? ("user" as const) : ("assistant" as const),
          content: it.content,
        }));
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
        await streamAdmissionChat(
          { message: text, history, check: checkRef.current },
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
        const msg = e instanceof Error ? e.message : "Có lỗi khi hỏi tư vấn viên.";
        patch((it) => ({ ...it, streaming: false, error: msg }));
      } finally {
        if (abortRef.current === ctrl) abortRef.current = null;
        setBusy(false);
      }
    },
    [busy]
  );

  const reset = useCallback(() => {
    abortRef.current?.abort();
    setBusy(false);
    setItems([]);
  }, []);

  return { items, busy, send, reset };
}
