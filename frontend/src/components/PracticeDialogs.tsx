import { useEffect, type ReactNode } from "react";
import type { CourseDetailOut, SessionOut } from "../api/types";
import { IconClose } from "./Icons";
import { describeSession } from "./practiceMeta";

function ModalDialog({
  open,
  title,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: ReactNode;
}) {
  useEffect(() => {
    if (!open) {
      return;
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="practice-modal-title"
    >
      <button
        type="button"
        aria-label="Đóng hộp thoại"
        onClick={onClose}
        className="absolute inset-0 bg-ink/25 backdrop-blur-sm"
      />
      <div className="liquid-glass-modal relative w-full max-w-[440px] rounded-[24px] p-6">
        <div className="flex items-start justify-between gap-3">
          <h2 id="practice-modal-title" className="text-[18px] font-medium text-ink">
            {title}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-page hover:text-ink"
          >
            <IconClose size={18} />
          </button>
        </div>
        <div className="mt-3">{children}</div>
      </div>
    </div>
  );
}

/**
 * Hỏi xác nhận khi người học sắp mở phiên mới trong khóa đã có phiên đang dở
 * (vì backend tự đóng phiên cũ thành bỏ dở nếu mở phiên mới).
 */
export function OpenSessionDialog({
  open,
  currentSession,
  course,
  pending,
  error,
  onContinueExisting,
  onAbandonAndStart,
  onClose,
}: {
  open: boolean;
  currentSession: SessionOut | null;
  course?: CourseDetailOut;
  pending: boolean;
  error: string | null;
  onContinueExisting: () => void;
  onAbandonAndStart: () => void;
  onClose: () => void;
}) {
  const info = currentSession ? describeSession(currentSession, course) : null;

  return (
    <ModalDialog open={open} title="Bạn đang có phiên làm dở" onClose={onClose}>
      <p className="text-[14px] leading-relaxed text-ink-2">
        Mỗi khóa chỉ giữ một phiên đang mở. Nếu mở phiên mới, phiên cũ{" "}
        {info ? <span className="font-medium text-ink">{info.title}</span> : null} (
        {currentSession ? `${currentSession.answered}/${currentSession.total} câu` : ""}) sẽ được
        tính là bỏ dở.
      </p>
      {error && <p className="mt-3 text-[13px] text-warn">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2.5">
        <button
          type="button"
          disabled={pending}
          onClick={onAbandonAndStart}
          className="h-[40px] rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-[#FCF1EB] hover:text-warn disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Đang mở..." : "Bỏ phiên cũ, mở phiên mới"}
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onContinueExisting}
          className="h-[40px] rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black disabled:cursor-not-allowed disabled:opacity-50"
        >
          Làm tiếp phiên cũ
        </button>
      </div>
    </ModalDialog>
  );
}

export type FinishDialogMode = "submit_partial" | "abandon";

/**
 * Xác nhận trước khi nộp bài còn câu bỏ trống hoặc dừng giữa chừng.
 */
export function FinishConfirmDialog({
  mode,
  unansweredCount,
  pending,
  error,
  onConfirm,
  onClose,
}: {
  mode: FinishDialogMode | null;
  unansweredCount: number;
  pending: boolean;
  error: string | null;
  onConfirm: () => void;
  onClose: () => void;
}) {
  const isAbandon = mode === "abandon";
  const title = isAbandon ? "Dừng phiên làm bài?" : "Nộp bài ngay?";

  return (
    <ModalDialog open={mode !== null} title={title} onClose={onClose}>
      <p className="text-[14px] leading-relaxed text-ink-2">
        {isAbandon
          ? "Phiên này sẽ kết thúc với trạng thái dừng giữa chừng và vẫn được lưu vào lịch sử học tập."
          : `Bạn còn ${unansweredCount} câu chưa trả lời. Nếu nộp ngay, các câu chưa làm sẽ không được tính điểm.`}
      </p>
      {error && <p className="mt-3 text-[13px] text-warn">{error}</p>}
      <div className="mt-6 flex flex-wrap justify-end gap-2.5">
        <button
          type="button"
          disabled={pending}
          onClick={onClose}
          className="h-[40px] rounded-full border border-field bg-white px-4 text-[13px] font-medium text-ink hover:bg-page disabled:cursor-not-allowed disabled:opacity-50"
        >
          Quay lại làm tiếp
        </button>
        <button
          type="button"
          disabled={pending}
          onClick={onConfirm}
          className={`h-[40px] rounded-full px-5 text-[13px] font-medium text-white disabled:cursor-not-allowed disabled:opacity-50 ${
            isAbandon ? "bg-warn hover:brightness-95" : "bg-ink hover:bg-black"
          }`}
        >
          {pending ? "Đang lưu..." : isAbandon ? "Dừng phiên" : "Nộp bài"}
        </button>
      </div>
    </ModalDialog>
  );
}
