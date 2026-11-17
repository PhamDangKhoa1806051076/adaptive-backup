import { createContext, useContext } from "react";
import type { SubjectOut } from "../api/types";

export interface SubjectContextValue {
  subjects: SubjectOut[];
  selectedSubject: SubjectOut | null;
  effectiveSubjectId: number | null;
  setSelectedSubjectId: (id: number) => void;
  isPending: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  refetchSubjects: () => Promise<void>;
}

export const SubjectContext = createContext<SubjectContextValue | null>(null);

export function useSubject(): SubjectContextValue {
  const context = useContext(SubjectContext);
  if (!context) {
    throw new Error("useSubject phải được sử dụng bên trong SubjectProvider.");
  }
  return context;
}
