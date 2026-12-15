import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";
import axios from "axios";
import { apiClient, sendEventsOnExit } from "./client";
import type {
  AnswerIn,
  AnswerResultOut,
  FinishReason,
  SessionEventIn,
  SessionOut,
  SessionSummaryOut,
  StartSessionIn,
} from "./types";

export async function startPracticeSession(data: StartSessionIn): Promise<SessionOut> {
  return (await apiClient.post<SessionOut>("/practice/sessions", data)).data;
}

export async function getCurrentSession(courseId: number): Promise<SessionOut | null> {
  return (
    await apiClient.get<SessionOut | null>("/practice/sessions/current", {
      params: { course_id: courseId },
    })
  ).data;
}

export async function getPracticeSession(sessionId: number): Promise<SessionOut> {
  return (await apiClient.get<SessionOut>(`/practice/sessions/${sessionId}`)).data;
}

export async function submitAnswer(sessionId: number, data: AnswerIn): Promise<AnswerResultOut> {
  return (
    await apiClient.post<AnswerResultOut>(`/practice/sessions/${sessionId}/answers`, data)
  ).data;
}

export async function postSessionEvents(sessionId: number, events: SessionEventIn[]): Promise<void> {
  await apiClient.post(`/practice/sessions/${sessionId}/events`, { events });
}

export async function finishPracticeSession(
  sessionId: number,
  reason: FinishReason = "submitted"
): Promise<SessionSummaryOut> {
  return (
    await apiClient.post<SessionSummaryOut>(`/practice/sessions/${sessionId}/finish`, { reason })
  ).data;
}

/** Gửi các sự kiện phiên làm bài còn chờ khi đóng tab hoặc rời trang. */
export function sendSessionEventsOnExit(sessionId: number, events: SessionEventIn[]): void {
  sendEventsOnExit(`/practice/sessions/${sessionId}/events`, events);
}

export function invalidateSessionRelated(
  queryClient: QueryClient,
  sessionId: number,
  courseId: number | undefined
): void {
  void queryClient.invalidateQueries({ queryKey: ["practice-session", sessionId] });
  if (courseId !== undefined) {
    void queryClient.invalidateQueries({ queryKey: ["practice-current", courseId] });
    void queryClient.invalidateQueries({ queryKey: ["behavior-analysis", courseId] });
    void queryClient.invalidateQueries({ queryKey: ["mastery", courseId] });
    void queryClient.invalidateQueries({ queryKey: ["profile", courseId] });
  }
  void queryClient.invalidateQueries({ queryKey: ["track-matrix"] });
  void queryClient.invalidateQueries({ queryKey: ["track-advice"] });
}

export function useCurrentSession(courseId: number | undefined) {
  return useQuery({
    queryKey: ["practice-current", courseId],
    queryFn: () => getCurrentSession(courseId as number),
    enabled: courseId !== undefined,
  });
}

export function usePracticeSession(sessionId: number) {
  return useQuery({
    queryKey: ["practice-session", sessionId],
    queryFn: () => getPracticeSession(sessionId),
    enabled: Number.isFinite(sessionId) && sessionId > 0,
  });
}

export function useStartSession() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: StartSessionIn) => startPracticeSession(data),
    onSuccess: (session) => {
      queryClient.setQueryData(["practice-session", session.id], session);
      queryClient.setQueryData(["practice-current", session.course_id], session);
      void queryClient.invalidateQueries({ queryKey: ["behavior-analysis", session.course_id] });
      void queryClient.invalidateQueries({ queryKey: ["profile", session.course_id] });
    },
  });
}

function applyAnswerToSession(session: SessionOut, result: AnswerResultOut): SessionOut {
  const questions = session.questions.map((q) =>
    q.id === result.question_id ? { ...q, result } : q
  );
  const answered = questions.filter((q) => q.result !== null).length;
  const correct = questions.filter((q) => q.result?.is_correct).length;
  return { ...session, questions, answered, correct };
}

export function useSubmitAnswer(sessionId: number, courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (data: AnswerIn) => submitAnswer(sessionId, data),
    onSuccess: (result) => {
      queryClient.setQueryData<SessionOut>(["practice-session", sessionId], (prev) =>
        prev ? applyAnswerToSession(prev, result) : prev
      );
      if (courseId !== undefined) {
        queryClient.setQueryData<SessionOut | null>(["practice-current", courseId], (prev) =>
          prev && prev.id === sessionId ? applyAnswerToSession(prev, result) : prev
        );
      }
    },
    onError: (err) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        invalidateSessionRelated(queryClient, sessionId, courseId);
      }
    },
  });
}

export function useFinishSession(sessionId: number, courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (reason: FinishReason) => finishPracticeSession(sessionId, reason),
    onSuccess: () => {
      invalidateSessionRelated(queryClient, sessionId, courseId);
    },
    onError: (err) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        invalidateSessionRelated(queryClient, sessionId, courseId);
      }
    },
  });
}

export function useAbandonCurrentSession(courseId: number | undefined) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (sessionId: number) => finishPracticeSession(sessionId, "abandoned"),
    onSuccess: (_summary, sessionId) => {
      invalidateSessionRelated(queryClient, sessionId, courseId);
    },
    onError: (err, sessionId) => {
      if (axios.isAxiosError(err) && err.response?.status === 409) {
        invalidateSessionRelated(queryClient, sessionId, courseId);
      }
    },
  });
}
