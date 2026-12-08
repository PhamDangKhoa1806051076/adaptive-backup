import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { FinanceOut, SummaryOut } from "./advising";
import { apiClient } from "./client";
import type { Triage } from "./tutor";

export type SupportStatus = "new" | "in_progress" | "done";
export type SupportTopic = Triage["topic"];

export const STATUS_LABELS: Record<SupportStatus, string> = {
  new: "Mới gửi",
  in_progress: "Đang xử lý",
  done: "Đã xong",
};

export const TOPIC_LABELS: Record<SupportTopic, string> = {
  hoc_vu: "Học vụ",
  tai_chinh: "Tài chính",
  tuyen_sinh: "Tuyển sinh",
  tam_ly: "Tâm lý",
  khac: "Khác",
};

export interface ChatLine {
  role: "user" | "learner" | "assistant";
  content: string;
}

export interface SupportOut {
  id: number;
  source: string;
  topic: SupportTopic;
  topic_label: string;
  crisis: boolean;
  question: string;
  note: string | null;
  status: SupportStatus;
  staff_note: string | null;
  created_at: string;
  updated_at: string;
}

export interface StaffSupportOut extends SupportOut {
  user_id: number | null;
  requester: string;
  contact: string | null;
  transcript: ChatLine[] | null;
  handled_by_name: string | null;
}

export interface StudentProfileOut {
  student: string;
  has_grades: boolean;
  summary: SummaryOut | null;
  finance: FinanceOut | null;
}

export interface SupportIn {
  source?: "advising" | "lesson" | "track";
  question: string;
  note?: string | null;
  contact?: string | null;
  transcript?: ChatLine[];
}

export interface PublicSupportIn {
  name: string;
  contact: string;
  question: string;
  note?: string | null;
  transcript?: ChatLine[];
}

const MINE = ["support", "mine"] as const;
const STAFF = ["support", "staff"] as const;

export function useMySupport(enabled = true) {
  return useQuery({
    queryKey: MINE,
    enabled,
    queryFn: async () =>
      (await apiClient.get<SupportOut[]>("/support/requests/mine")).data,
  });
}

export function useCreateSupport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (body: SupportIn) =>
      (await apiClient.post<SupportOut>("/support/requests", body)).data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: MINE }),
  });
}

export function useCreatePublicSupport() {
  return useMutation({
    mutationFn: async (body: PublicSupportIn) =>
      (await apiClient.post<SupportOut>("/support/public", body)).data,
  });
}

export function useStaffSupport(filter: {
  status?: SupportStatus;
  topic?: SupportTopic;
}) {
  return useQuery({
    queryKey: [...STAFF, filter],
    queryFn: async () =>
      (
        await apiClient.get<StaffSupportOut[]>("/support/requests", {
          params: filter,
        })
      ).data,
    refetchInterval: 30_000,
  });
}

export function useUpdateSupport() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async ({
      id,
      ...body
    }: {
      id: number;
      status?: SupportStatus;
      staff_note?: string;
    }) =>
      (await apiClient.patch<StaffSupportOut>(`/support/requests/${id}`, body))
        .data,
    onSuccess: () => void qc.invalidateQueries({ queryKey: STAFF }),
  });
}

/** Cán bộ: hồ sơ học vụ của sinh viên gửi yêu cầu, chỉ tải khi mở ô. */
export function useStudentProfile(id: number, enabled: boolean) {
  return useQuery({
    queryKey: ["support", "profile", id],
    enabled,
    queryFn: async () =>
      (
        await apiClient.get<StudentProfileOut>(
          `/support/requests/${id}/profile`,
        )
      ).data,
  });
}

/** Vài tin chat gần nhất (bỏ tin đang viết / lỗi) để cán bộ đọc bối cảnh. */
export function recentTranscript(
  items: {
    role: "learner" | "assistant";
    content: string;
    streaming?: boolean;
    error?: string;
  }[],
  limit = 6,
): ChatLine[] {
  return items
    .filter((it) => !it.streaming && !it.error && it.content.trim())
    .slice(-limit)
    .map((it) => ({ role: it.role, content: it.content.slice(0, 4000) }));
}
