import { useMutation, useQuery } from "@tanstack/react-query";
import { apiClient } from "./client";
import { streamSse, type StreamHandlers } from "./tutor";

/** Tư vấn tuyển sinh công khai (không cần đăng nhập). Mọi số liệu là số liệu mẫu. */

export interface YearScore {
  year: number;
  score: number;
}

export interface AdmissionProgram {
  code: string;
  track: string;
  title: string;
  summary: string;
  careers: string[];
  combos: string[];
  quota: number;
  cutoffs: Record<string, YearScore[]>;
}

export interface AdmissionOption {
  code: string;
  label: string;
  points: number;
}

export interface ProgramsOut {
  note: string;
  source: string;
  rules_source: string;
  years: number[];
  methods: { code: string; label: string; scale: number }[];
  combos: { code: string; subjects: string[] }[];
  areas: AdmissionOption[];
  groups: AdmissionOption[];
  questions: { dimension: string; label: string; text: string }[];
  programs: AdmissionProgram[];
  ai_mode: "fake" | "ollama";
}

export interface CheckIn {
  combo: string;
  scores: number[];
  area: string;
  group: string;
}

export type Chance = "high" | "consider" | "low";

export interface CheckOut {
  note: string;
  combo: string | null;
  subjects: string[];
  scores: number[] | null;
  raw_total: number;
  priority: number;
  total: number;
  year: number;
  method: string;
  programs: {
    code: string;
    title: string;
    cutoff: number;
    diff: number;
    chance: Chance;
    chance_label: string;
    trend: { years: number[]; values: number[]; change: number; direction: string };
  }[];
  not_accepting: { code: string; title: string; combos: string[] }[];
}

export interface InterestOut {
  note: string;
  programs: { code: string; track: string; title: string; match: number; reasons: string[] }[];
}

export interface AdmissionHistoryItem {
  role: "user" | "assistant";
  content: string;
}

export function useAdmissionPrograms() {
  return useQuery({
    queryKey: ["admissions", "programs"],
    queryFn: async () => (await apiClient.get<ProgramsOut>("/admissions/programs")).data,
    staleTime: 10 * 60 * 1000,
  });
}

export function useAdmissionCheck() {
  return useMutation({
    mutationFn: async (body: CheckIn) =>
      (await apiClient.post<CheckOut>("/admissions/check", body)).data,
  });
}

export function useAdmissionInterest() {
  return useMutation({
    mutationFn: async (answers: number[]) =>
      (await apiClient.post<InterestOut>("/admissions/interest", { answers })).data,
  });
}

export async function streamAdmissionChat(
  body: { message: string; history: AdmissionHistoryItem[]; check: CheckIn | null },
  handlers: StreamHandlers,
  signal?: AbortSignal
): Promise<void> {
  await streamSse("/admissions/chat", body, handlers, signal);
}
