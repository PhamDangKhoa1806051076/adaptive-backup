import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { extractApiErrorMessage } from "../api/errors";
import {
  useCreatePublicSupport,
  useCreateSupport,
  type ChatLine,
  type SupportOut,
} from "../api/support";
import { IconCheck, IconClose, IconUsers } from "./Icons";

const field =
  "liquid-glass-input w-full rounded-[14px] px-3.5 py-2.5 text-[13px] text-ink placeholder:text-faint";

/**
 * Hộp "Nhờ cán bộ hỗ trợ": gửi câu hỏi kèm vài tin chat gần nhất cho cán bộ của khoa.
 * Cha chỉ gắn hộp khi mở (mỗi lần mở là trạng thái mới). public = trang tuyển sinh (không đăng nhập): bắt buộc tên và cách liên lạc.
 */
export function SupportDialog({
  onClose,
  defaultQuestion,
  transcript,
  isPublic = false,
}: {
  onClose: () => void;
  defaultQuestion: string;
  transcript: ChatLine[];
  isPublic?: boolean;
}) {
  const student = useCreateSupport();
  const guest = useCreatePublicSupport();
  const mutation = isPublic ? guest : student;
  const [question, setQuestion] = useState(defaultQuestion);
  const [note, setNote] = useState("");
  const [name, setName] = useState("");
  const [contact, setContact] = useState("");
  const [sent, setSent] = useState<SupportOut | null>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const done = (r: SupportOut) => setSent(r);
    if (isPublic) {
      guest.mutate(
        {
          name: name.trim(),
          contact: contact.trim(),
          question: question.trim(),
          note: note || null,
          transcript,
        },
        { onSuccess: done },
      );
    } else {
      student.mutate(
        {
          source: "advising",
          question: question.trim(),
          note: note || null,
          contact: contact || null,
          transcript,
        },
        { onSuccess: done },
      );
    }
  };

  const ready =
    question.trim() &&
    (!isPublic || (name.trim() && contact.trim().length >= 5));

  // Portal ra body: khung chat có backdrop-filter làm "fixed" bên trong bị neo theo khung
  return createPortal(
    <div className="fixed inset-0 z-[60] flex items-center justify-center p-4">
      <div
        aria-hidden="true"
        onClick={onClose}
        className="absolute inset-0 bg-ink/40 backdrop-blur-[2px]"
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Nhờ cán bộ hỗ trợ"
        className="liquid-glass-card relative w-full max-w-[520px] rounded-[24px] bg-white px-6 py-5"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex h-10 w-10 items-center justify-center rounded-[14px] bg-brand-soft text-brand">
              <IconUsers size={18} />
            </span>
            <div>
              <h2 className="text-[16px] font-semibold text-ink">
                Nhờ cán bộ hỗ trợ
              </h2>
              <p className="text-[12px] text-muted">
                Cán bộ của khoa sẽ đọc và liên hệ lại với bạn.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="rounded-full p-1.5 text-muted transition hover:bg-page hover:text-ink"
          >
            <IconClose size={16} />
          </button>
        </div>

        {sent ? (
          <div className="mt-5 space-y-3 text-[13px] text-ink-2">
            <p className="flex items-center gap-2 font-medium text-ok">
              <IconCheck size={16} /> Đã gửi yêu cầu (chủ đề: {sent.topic_label}
              ).
            </p>
            <p>
              {isPublic
                ? "Cán bộ tuyển sinh sẽ liên hệ với bạn qua thông tin bạn để lại."
                : 'Bạn theo dõi trạng thái và lời nhắn của cán bộ ở mục "Yêu cầu hỗ trợ của tôi" trên trang Tư vấn học vụ.'}
            </p>
            {sent.crisis && (
              <p className="rounded-[12px] bg-[#FBF0E9] px-3 py-2 text-warn">
                Yêu cầu của bạn được ưu tiên xử lý. Nếu bạn đang gặp nguy hiểm
                ngay lúc này, hãy gọi 115 hoặc nhờ người ở gần giúp đỡ.
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white hover:bg-black"
              >
                Đóng
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4 space-y-3">
            {isPublic && (
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={120}
                  placeholder="Họ tên *"
                  aria-label="Họ tên"
                  className={field}
                />
                <input
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  maxLength={200}
                  placeholder="SĐT, Zalo hoặc email *"
                  aria-label="Cách liên lạc"
                  className={field}
                />
              </div>
            )}
            <label className="block text-[12px] text-muted">
              Bạn cần hỗ trợ việc gì?
              <textarea
                value={question}
                onChange={(e) => setQuestion(e.target.value)}
                maxLength={2000}
                rows={3}
                className={`${field} mt-1 resize-none`}
              />
            </label>
            <label className="block text-[12px] text-muted">
              Ghi chú thêm (thời gian tiện liên lạc, hoàn cảnh…)
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                maxLength={2000}
                rows={2}
                className={`${field} mt-1 resize-none`}
              />
            </label>
            {!isPublic && (
              <input
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                maxLength={200}
                placeholder="SĐT hoặc Zalo (không bắt buộc, mặc định liên hệ qua email tài khoản)"
                aria-label="Cách liên lạc"
                className={field}
              />
            )}
            {transcript.length > 0 && (
              <p className="text-[11.5px] text-faint">
                Kèm theo {transcript.length} tin chat gần nhất để cán bộ hiểu
                bối cảnh.
              </p>
            )}
            {mutation.error && (
              <p className="text-[12px] text-warn">
                {extractApiErrorMessage(
                  mutation.error,
                  "Không gửi được, bạn thử lại nhé.",
                )}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full border border-line bg-white px-4 py-2 text-[13px] text-muted hover:text-ink"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={!ready || mutation.isPending}
                className="rounded-full bg-ink px-4 py-2 text-[13px] font-medium text-white hover:bg-black disabled:bg-ink/40"
              >
                {mutation.isPending ? "Đang gửi…" : "Gửi cho cán bộ"}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>,
    document.body,
  );
}
