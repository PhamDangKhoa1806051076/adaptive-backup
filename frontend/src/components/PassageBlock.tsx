import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

/** Hiển thị đoạn văn hoặc bảng dữ liệu đi kèm câu hỏi (hỗ trợ bảng Markdown GFM). */
export function PassageBlock({
  content,
  className = "",
}: {
  content: string;
  className?: string;
}) {
  return (
    <div
      className={`liquid-glass-surface overflow-x-auto rounded-[16px] border-l-[3px] border-l-brand px-4 py-3 text-ink-2 ${className}`}
    >
      <div className="prose prose-sm max-w-none text-[13px] leading-relaxed prose-p:my-1.5 prose-table:my-2 prose-table:text-[13px] prose-th:px-2.5 prose-th:py-1.5 prose-td:px-2.5 prose-td:py-1.5 prose-code:before:content-none prose-code:after:content-none">
        <ReactMarkdown remarkPlugins={[remarkGfm]}>{content}</ReactMarkdown>
      </div>
    </div>
  );
}
