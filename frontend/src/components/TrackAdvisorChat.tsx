import { useEffect, useMemo, useRef } from "react";
import type { TrackAdviceOut, TrackMatrixOut, TrackNode } from "../api/types";
import { useTutorChat } from "../hooks/useTutorChat";
import { TutorChatPanel } from "./TutorChatPanel";

export interface ChatPromptRequest {
  id: number;
  text: string;
}

function welcomeText(matrix: TrackMatrixOut, advice: TrackAdviceOut | undefined): string {
  const headline = advice?.headline
    ? `Theo bản phân tích bên trái: "${advice.headline}"`
    : `Mình đã nắm cấu trúc ${matrix.nodes.length} môn của mục tiêu ${matrix.track.title}.`;
  return `${headline}\n\nBạn muốn hỏi sâu thêm về môn nào, cách xử lý cảnh báo, lộ trình học tiếp theo hay một kiến thức trong các môn thì cứ nhắn ở đây nhé.`;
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
  const chat = useTutorChat({ scope: "track", track_code: matrix.track.code });
  const { send } = chat;
  const lastPromptId = useRef<number>(0);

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

  // Nhận câu hỏi chuyển tiếp từ khung Cố vấn bên trái
  useEffect(() => {
    if (!externalPrompt || externalPrompt.id === lastPromptId.current) return;
    lastPromptId.current = externalPrompt.id;
    void send(externalPrompt.text, `Từ mục Cố vấn · ${matrix.track.title}`);
  }, [externalPrompt, matrix.track.title, send]);

  return (
    <TutorChatPanel
      title="Hỏi đáp tiếp với Trợ lý AI"
      subtitle={
        <>
          Đang bám ngữ cảnh: <span className="font-medium text-ink-2">{matrix.track.title}</span>
          {selected ? ` · ${selected.subject_code}` : ""}
        </>
      }
      aiMode={chat.aiMode}
      items={chat.items}
      loading={chat.loading}
      busy={chat.busy}
      welcome={welcomeText(matrix, advice)}
      quickPrompts={quickPrompts}
      placeholder={`Hỏi thêm về ${matrix.track.title}, môn ${selected?.subject_code ?? "nào đó"} hoặc cảnh báo bên trái…`}
      onSend={(text) => void send(text)}
      onReset={() => void chat.reset()}
    />
  );
}
