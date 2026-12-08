import { useState, type ReactNode } from "react";
import { extractApiErrorMessage } from "../api/errors";
import {
  STATUS_LABELS,
  TOPIC_LABELS,
  useStaffSupport,
  useStudentProfile,
  useUpdateSupport,
  type StaffSupportOut,
  type SupportStatus,
  type SupportTopic,
} from "../api/support";
import { useAuth } from "../auth/useAuth";

const STATUS_TABS: { value: SupportStatus | undefined; label: string }[] = [
  { value: undefined, label: "Tất cả" },
  { value: "new", label: STATUS_LABELS.new },
  { value: "in_progress", label: STATUS_LABELS.in_progress },
  { value: "done", label: STATUS_LABELS.done },
];

function Chip({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "warn" | "ok" | "brand";
}) {
  const cls = {
    neutral: "border-line bg-white text-muted",
    warn: "border-warn/30 bg-[#FBF0E9] text-warn",
    ok: "border-ok/30 bg-[#E9F5F0] text-ok",
    brand: "border-brand/20 bg-brand-soft text-brand-ink",
  }[tone];
  return (
    <span
      className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${cls}`}
    >
      {children}
    </span>
  );
}

const gpa = (x: number | null) => (x == null ? "–" : x.toFixed(2));
const money = (x: number, currency: string) =>
  `${x.toLocaleString("vi-VN")} ${currency}`;

/** Hồ sơ học vụ của sinh viên (cùng số với trang Tư vấn học vụ), chỉ tải khi cán bộ mở. */
function StudentProfile({ id }: { id: number }) {
  const [open, setOpen] = useState(false);
  const q = useStudentProfile(id, open);
  const s = q.data?.summary;
  const f = q.data?.finance;
  return (
    <details
      className="mt-2 text-[12px]"
      onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}
    >
      <summary className="cursor-pointer text-brand-ink">Hồ sơ học vụ</summary>
      <div className="mt-2 space-y-2 rounded-[12px] bg-page px-3 py-2.5 text-ink-2">
        {q.isPending && <p className="text-muted">Đang tải…</p>}
        {q.error && (
          <p className="text-warn">
            {extractApiErrorMessage(q.error, "Không tải được hồ sơ.")}
          </p>
        )}
        {q.data && !q.data.has_grades && (
          <p className="text-muted">Sinh viên chưa nhập bảng điểm.</p>
        )}
        {s && (
          <>
            <p>
              Học kỳ {s.current_term} · GPA tích lũy <b>{gpa(s.gpa)}</b> (
              {s.classification ?? "chưa xếp loại"}) · tích lũy{" "}
              {s.earned_credits}/{s.total_credits} tín chỉ
              {s.debt_credits > 0 && `, nợ ${s.debt_credits} tín chỉ`}
            </p>
            {s.warnings.length > 0 && (
              <ul className="space-y-0.5">
                {s.warnings.map((w) => (
                  <li
                    key={w.code}
                    className={
                      w.level === "warning" ? "text-warn" : "text-muted"
                    }
                  >
                    {w.level === "warning" ? "Đang cảnh báo" : "Sát ngưỡng"}:{" "}
                    {w.label}
                  </li>
                ))}
              </ul>
            )}
            {s.debts.length > 0 && (
              <p>
                Môn nợ:{" "}
                {s.debts
                  .map(
                    (d) =>
                      `${d.code} ${d.title} (${d.score10})` +
                      (d.blocks.length ? `, chặn ${d.blocks.length} môn` : ""),
                  )
                  .join("; ")}
              </p>
            )}
          </>
        )}
        {f && f.plans.length > 0 && (
          <p>
            Học phí kỳ tới:{" "}
            {f.plans
              .map(
                (p) =>
                  `${p.label} ${money(p.fee, f.currency)} (${p.credits} tc)`,
              )
              .join(" · ")}
            {f.scholarship &&
              ` · ${f.scholarship.name}: ${f.scholarship.eligible ? "đạt" : "chưa đạt"}`}
          </p>
        )}
      </div>
    </details>
  );
}

function RequestCard({ r }: { r: StaffSupportOut }) {
  const update = useUpdateSupport();
  const [note, setNote] = useState(r.staff_note ?? "");
  const save = (status?: SupportStatus) =>
    update.mutate({ id: r.id, status, staff_note: note });
  return (
    <li
      className={`liquid-glass-card rounded-[20px] px-5 py-4 ${r.crisis && r.status !== "done" ? "ring-1 ring-warn/60" : ""}`}
    >
      <div className="flex flex-wrap items-center gap-1.5">
        {r.crisis && <Chip tone="warn">Cần hỗ trợ ngay</Chip>}
        <Chip
          tone={
            r.status === "done" ? "ok" : r.status === "new" ? "warn" : "neutral"
          }
        >
          {STATUS_LABELS[r.status]}
        </Chip>
        <Chip tone="brand">{r.topic_label}</Chip>
        <Chip>
          {r.source === "admission" ? "Trang tuyển sinh" : "Tư vấn học vụ"}
        </Chip>
        <span className="ml-auto text-[11px] text-faint">
          {new Date(r.created_at).toLocaleString("vi-VN")}
        </span>
      </div>
      <p className="mt-2 text-[13px] font-medium text-ink">{r.requester}</p>
      {r.contact && (
        <p className="text-[12px] text-muted">Liên lạc: {r.contact}</p>
      )}
      <p className="mt-2 whitespace-pre-line text-[13px] text-ink-2">
        {r.question}
      </p>
      {r.note && (
        <p className="mt-1 text-[12px] text-muted">Ghi chú: {r.note}</p>
      )}
      {r.user_id != null && <StudentProfile id={r.id} />}
      {r.transcript && r.transcript.length > 0 && (
        <details className="mt-2 text-[12px]">
          <summary className="cursor-pointer text-brand-ink">
            Xem {r.transcript.length} tin chat gần nhất
          </summary>
          <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto rounded-[12px] bg-page px-3 py-2">
            {r.transcript.map((m, i) => (
              <li key={i} className="whitespace-pre-line">
                <span className="font-semibold">
                  {m.role === "assistant" ? "AI" : "Người hỏi"}:
                </span>{" "}
                {m.content}
              </li>
            ))}
          </ul>
        </details>
      )}
      <textarea
        value={note}
        onChange={(e) => setNote(e.target.value)}
        rows={2}
        maxLength={4000}
        placeholder="Lời nhắn cho sinh viên / ghi chú xử lý (sinh viên đăng nhập sẽ thấy)"
        className="liquid-glass-input mt-3 w-full resize-none rounded-[14px] px-3.5 py-2.5 text-[13px]"
      />
      <div className="mt-2 flex flex-wrap items-center justify-end gap-2">
        {r.handled_by_name && (
          <span className="mr-auto text-[11px] text-faint">
            Xử lý: {r.handled_by_name}
          </span>
        )}
        {update.error && (
          <span className="text-[12px] text-warn">
            {extractApiErrorMessage(update.error, "Không lưu được.")}
          </span>
        )}
        <button
          type="button"
          disabled={update.isPending}
          onClick={() => save()}
          className="rounded-full border border-line bg-white px-3.5 py-1.5 text-[12px] text-muted hover:text-ink"
        >
          Lưu ghi chú
        </button>
        {r.status !== "in_progress" && r.status !== "done" && (
          <button
            type="button"
            disabled={update.isPending}
            onClick={() => save("in_progress")}
            className="rounded-full border border-brand/30 bg-brand-soft px-3.5 py-1.5 text-[12px] font-medium text-brand-ink"
          >
            Nhận xử lý
          </button>
        )}
        {r.status !== "done" ? (
          <button
            type="button"
            disabled={update.isPending}
            onClick={() => save("done")}
            className="rounded-full bg-ink px-3.5 py-1.5 text-[12px] font-medium text-white hover:bg-black"
          >
            Đánh dấu đã xong
          </button>
        ) : (
          <button
            type="button"
            disabled={update.isPending}
            onClick={() => save("in_progress")}
            className="rounded-full border border-line bg-white px-3.5 py-1.5 text-[12px] text-muted hover:text-ink"
          >
            Mở lại
          </button>
        )}
      </div>
    </li>
  );
}

/** Trang cán bộ: yêu cầu hỗ trợ từ khung chat tư vấn và trang tuyển sinh. */
export function SupportStaffPage() {
  const { user } = useAuth();
  const [status, setStatus] = useState<SupportStatus | undefined>("new");
  const [topic, setTopic] = useState<SupportTopic | undefined>(undefined);
  const staff = user?.role === "teacher" || user?.role === "admin";
  const list = useStaffSupport({ status, topic });

  if (!staff) {
    return (
      <p className="text-[13px] text-muted">
        Trang này dành cho giảng viên và cán bộ quản trị.
      </p>
    );
  }
  return (
    <div className="mx-auto max-w-[900px] space-y-5">
      <div>
        <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">
          Yêu cầu hỗ trợ
        </h1>
        <p className="mt-1 text-[13px] text-muted">
          Sinh viên và học sinh nhờ cán bộ từ khung chat tư vấn. Yêu cầu có dấu
          hiệu khủng hoảng luôn nằm đầu danh sách.
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.label}
            type="button"
            onClick={() => setStatus(t.value)}
            className={`rounded-full border px-3.5 py-1.5 text-[12px] transition ${
              status === t.value
                ? "border-ink bg-ink text-white"
                : "border-line bg-white text-muted hover:text-ink"
            }`}
          >
            {t.label}
          </button>
        ))}
        <select
          value={topic ?? ""}
          onChange={(e) =>
            setTopic((e.target.value || undefined) as SupportTopic | undefined)
          }
          aria-label="Lọc theo chủ đề"
          className="liquid-glass-input ml-auto rounded-full px-3 py-1.5 text-[12px]"
        >
          <option value="">Mọi chủ đề</option>
          {Object.entries(TOPIC_LABELS).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {list.isPending && (
        <div className="h-28 animate-pulse rounded-[24px] bg-white/80" />
      )}
      {list.error && (
        <p className="text-[13px] text-warn">
          {extractApiErrorMessage(list.error, "Không tải được.")}
        </p>
      )}
      {list.data && list.data.length === 0 && (
        <p className="rounded-[20px] bg-white/70 px-5 py-6 text-center text-[13px] text-muted">
          Không có yêu cầu nào.
        </p>
      )}
      <ul className="space-y-3">
        {list.data?.map((r) => (
          <RequestCard key={`${r.id}-${r.updated_at}`} r={r} />
        ))}
      </ul>
    </div>
  );
}
