import { useQuery } from "@tanstack/react-query";
import { useCallback, useMemo, useState, type ReactNode } from "react";
import { getSubjects } from "../api/content";
import { queryKeys } from "../api/queryKeys";
import { SubjectContext, type SubjectContextValue } from "./useSubject";

const STORAGE_KEY = "adaptive_edu_selected_subject_id";

function readStoredSubjectId(): number | null {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw || !/^\d+$/.test(raw)) {
      return null;
    }
    const parsed = Number(raw);
    return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
  } catch {
    return null;
  }
}

export function SubjectProvider({ children }: { children: ReactNode }) {
  const [selectedSubjectId, setSelectedSubjectIdState] = useState<
    number | null
  >(() => readStoredSubjectId());

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });

  const { refetch } = subjectsQuery;

  const setSelectedSubjectId = useCallback((id: number) => {
    setSelectedSubjectIdState(id);
    try {
      window.localStorage.setItem(STORAGE_KEY, String(id));
    } catch {
      // Ignore storage write errors
    }
  }, []);

  const refetchSubjects = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const value = useMemo<SubjectContextValue>(() => {
    const subjects = subjectsQuery.data ?? [];
    const selectedSubject =
      subjects.find((s) => s.id === selectedSubjectId) ?? subjects[0] ?? null;
    const effectiveSubjectId = selectedSubject ? selectedSubject.id : null;

    return {
      subjects,
      selectedSubject,
      effectiveSubjectId,
      setSelectedSubjectId,
      isPending: subjectsQuery.isPending,
      isFetching: subjectsQuery.isFetching,
      isError: subjectsQuery.isError,
      error: subjectsQuery.error,
      refetchSubjects,
    };
  }, [
    refetchSubjects,
    selectedSubjectId,
    setSelectedSubjectId,
    subjectsQuery.data,
    subjectsQuery.error,
    subjectsQuery.isError,
    subjectsQuery.isFetching,
    subjectsQuery.isPending,
  ]);

  return (
    <SubjectContext.Provider value={value}>{children}</SubjectContext.Provider>
  );
}
