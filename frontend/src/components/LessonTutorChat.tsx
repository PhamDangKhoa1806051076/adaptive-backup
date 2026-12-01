import { useMemo } from "react";
import type { LessonOut, SkillOut } from "../api/types";
import { useTutorChat } from "../hooks/useTutorChat";
import { TutorChatPanel } from "./TutorChatPanel";

/** Gia sư AI của một bài: trả lời dựa trên nội dung khóa học và kết quả học của chính người học. */
export function LessonTutorChat({
  lesson,
  sectionTitles,
  skills,
}: {
  lesson: LessonOut;
  sectionTitles: string[];
  skills: SkillOut[];
}) {
  const chat = useTutorChat({ scope: "lesson", lesson_id: lesson.id });

  const quickPrompts = useMemo(() => {
    const list = ["Tóm tắt ý chính của bài này giúp mình"];
    const topic = sectionTitles.find((t) => t && !/tóm tắt|tổng quan|mở đầu|giới thiệu/i.test(t));
    if (topic) list.push(`Giải thích kỹ hơn phần "${topic.replace(/^\d+\.\s*/, "")}"`);
    if (lesson.exercise_count > 0) list.push("Mình hay sai ở đâu trong bài tập của bài này?");
    return list.slice(0, 3);
  }, [sectionTitles, lesson.exercise_count]);

  const skillText = skills.map((s) => s.name).join(", ");
  return (
    <TutorChatPanel
      title="Hỏi gia sư AI"
      subtitle={
        <>
          Theo bài: <span className="font-medium text-ink-2">{lesson.title}</span>
        </>
      }
      aiMode={chat.aiMode}
      items={chat.items}
      loading={chat.loading}
      busy={chat.busy}
      welcome={
        `Chào bạn! Mình là gia sư AI của bài **${lesson.title}**` +
        (skillText ? ` (kỹ năng: ${skillText})` : "") +
        ". Mình trả lời dựa trên nội dung khóa học và kết quả luyện tập của bạn, kèm nguồn trích để bạn đối chiếu. Bạn chưa hiểu chỗ nào cứ hỏi nhé."
      }
      quickPrompts={quickPrompts}
      placeholder="Hỏi về khái niệm, ví dụ, câu bài tập vừa làm sai…"
      onSend={(text) => void chat.send(text)}
      onReset={() => void chat.reset()}
      currentLessonId={lesson.id}
      maxHeight={520}
    />
  );
}
