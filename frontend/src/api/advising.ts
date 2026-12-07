import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiClient } from "./client";

export interface GradeOut {
  id: number;
  subject_code: string;
  title: string;
  credits: number;
  term: number;
  score10: number;
  letter: string;
  point4: number;
  passed: boolean;
  in_curriculum: boolean;
}

export interface GradeIn {
  subject_code: string;
  title?: string | null;
  credits?: number | null;
  term: number;
  score10: number;
}

export interface SubjectOut {
  code: string;
  title: string;
  credits: number;
  semester: number;
  required: boolean;
  prerequisites: string[];
  course_id: number | null;
}

export interface CurriculumOut {
  program: string;
  total_credits: number;
  rules_source: string;
  pass_min10: number;
  retake_policy: string;
  grade_scale: { letter: string; min10: number; point4: number }[];
  subjects: SubjectOut[];
}

export interface DebtOut {
  code: string;
  title: string;
  credits: number;
  score10: number;
  attempts: number;
  required: boolean;
  blocks: string[];
  blocks_direct: string[];
  course_id: number | null;
}

export interface ImprovementOut {
  code: string;
  title: string;
  credits: number;
  score10: number;
  letter: string;
  point4: number;
  target_point4: number;
  target_min10: number;
  gpa_gain: number;
  course_id: number | null;
}

export interface AcademicWarning {
  code: string;
  level: "warning" | "near";
  value: number;
  limit: number;
  label: string;
}

export interface SummaryOut {
  program: string;
  rules_source: string;
  current_term: number;
  year: number;
  gpa: number | null;
  classification: string | null;
  graded_credits: number;
  earned_credits: number;
  debt_credits: number;
  total_credits: number;
  remaining_credits: number;
  terms: { term: number; gpa: number | null; credits: number; failed_credits: number; failed_ratio: number }[];
  debts: DebtOut[];
  improvements: ImprovementOut[];
  warnings: AcademicWarning[];
  honors: { retake_credits: number; limit_credits: number; over: boolean };
  next_subjects: { code: string; title: string; credits: number; semester: number }[];
}

export interface SimulateIn {
  target_gpa?: number | null;
  retakes: { code: string; score10: number }[];
}

export interface SimulateOut {
  applied: { code: string; score10: number }[];
  gpa_before: number | null;
  gpa_after: number | null;
  classification_after: string | null;
  earned_after: number;
  target: {
    target_gpa: number;
    remaining_credits: number;
    needed_avg4: number | null;
    needed_min10: number | null;
    feasible: boolean;
    best_possible: number;
  } | null;
}

export interface PlanSubjectOut {
  code: string;
  title: string;
  credits: number;
  kind: string;
  fee: number;
}

export interface PlanOut {
  key: "saving" | "full";
  label: string;
  subjects: PlanSubjectOut[];
  other_credits: number;
  other_label: string;
  credits: number;
  fee: number;
  load_per_term: number;
  remaining_after: number;
  terms_to_graduate: number;
}

export interface ScholarshipOut {
  name: string;
  term: number;
  eligible: boolean;
  conditions: { label: string; ok: boolean; value: string }[];
}

export interface FinanceOut {
  source: string;
  currency: string;
  price_per_credit: number;
  retake_factor: number;
  min_credits: number;
  max_credits: number;
  plans: PlanOut[];
  fee_difference: number;
  scholarship: ScholarshipOut | null;
  payment_deadline: string;
}

const KEY = ["advising"] as const;

export function useCurriculum() {
  return useQuery({
    queryKey: [...KEY, "curriculum"],
    queryFn: async () => (await apiClient.get<CurriculumOut>("/advising/curriculum")).data,
    staleTime: 10 * 60 * 1000,
  });
}

export function useGrades() {
  return useQuery({
    queryKey: [...KEY, "grades"],
    queryFn: async () => (await apiClient.get<GradeOut[]>("/advising/grades")).data,
  });
}

export function useAdvisingSummary() {
  return useQuery({
    queryKey: [...KEY, "summary"],
    queryFn: async () => (await apiClient.get<SummaryOut>("/advising/summary")).data,
  });
}

export function useAdvisingFinance() {
  return useQuery({
    queryKey: [...KEY, "finance"],
    queryFn: async () => (await apiClient.get<FinanceOut>("/advising/finance")).data,
  });
}

function useInvalidate() {
  const qc = useQueryClient();
  return () => {
    void qc.invalidateQueries({ queryKey: [...KEY, "grades"] });
    void qc.invalidateQueries({ queryKey: [...KEY, "summary"] });
    void qc.invalidateQueries({ queryKey: [...KEY, "finance"] });
  };
}

export function useAddGrade() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (data: GradeIn) =>
      (await apiClient.post<GradeOut>("/advising/grades", data)).data,
    onSuccess: invalidate,
  });
}

export function useUpdateGrade() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async ({ id, ...data }: { id: number; score10?: number; term?: number }) =>
      (await apiClient.patch<GradeOut>(`/advising/grades/${id}`, data)).data,
    onSuccess: invalidate,
  });
}

export function useDeleteGrade() {
  const invalidate = useInvalidate();
  return useMutation({
    mutationFn: async (id: number) => {
      await apiClient.delete(`/advising/grades/${id}`);
    },
    onSuccess: invalidate,
  });
}

export function useSimulate() {
  return useMutation({
    mutationFn: async (data: SimulateIn) =>
      (await apiClient.post<SimulateOut>("/advising/simulate", data)).data,
  });
}
