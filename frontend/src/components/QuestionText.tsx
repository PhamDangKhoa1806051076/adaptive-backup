import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Xuống dòng đơn ngoài khối code thành ngắt dòng cứng, giữ đúng cách soạn câu hỏi cũ. */
function keepLineBreaks(text: string): string {
  return text
    .split(/(```[\s\S]*?```)/g)
    .map((part) => (part.startsWith("```") ? part : part.replace(/([^\n])\n(?!\n)/g, "$1  \n")))
    .join("");
}

/** Nội dung câu hỏi dạng markdown: `code` nội dòng, khối ```code``` giữ thụt lề, bảng GFM. */
export function QuestionText({ content, className = "" }: { content: string; className?: string }) {
  return (
    <div
      className={`prose max-w-none text-inherit prose-p:my-1.5 prose-pre:my-3 prose-pre:rounded-[12px] prose-pre:bg-ink prose-pre:px-4 prose-pre:py-3 prose-pre:text-[13px] prose-pre:leading-relaxed prose-code:rounded prose-code:bg-page prose-code:px-1 prose-code:py-0.5 prose-code:font-medium prose-code:text-ink prose-code:before:content-none prose-code:after:content-none [&_pre_code]:bg-transparent [&_pre_code]:p-0 [&_pre_code]:font-normal [&_pre_code]:text-white ${className}`}
    >
      <ReactMarkdown remarkPlugins={[remarkGfm]}>{keepLineBreaks(content)}</ReactMarkdown>
    </div>
  );
}
