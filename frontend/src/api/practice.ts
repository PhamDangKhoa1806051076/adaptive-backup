import { apiClient } from "./client";
import type {
  PracticeSessionCreateIn,
  PracticeSessionDetailOut,
  PracticeSessionFinishOut,
  PracticeSessionListParams,
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
  SubmitAnswerIn,
  SubmitAnswerOut,
} from "./types";

export async function startSession(
  payload: PracticeSessionCreateIn
): Promise<PracticeSessionStartOut> {
  const response = await apiClient.post<PracticeSessionStartOut>(
    "/practice/sessions",
    payload
  );
  return response.data;
}

export async function getSession(
  sessionId: number
): Promise<PracticeSessionDetailOut> {
  const response = await apiClient.get<PracticeSessionDetailOut>(
    `/practice/sessions/${sessionId}`
  );
  return response.data;
}

export async function listSessions(
  params?: PracticeSessionListParams
): Promise<PracticeSessionSummaryOut[]> {
  const response = await apiClient.get<PracticeSessionSummaryOut[]>(
    "/practice/sessions",
    { params }
  );
  return response.data;
}

export async function submitAnswer(
  sessionId: number,
  payload: SubmitAnswerIn
): Promise<SubmitAnswerOut> {
  const response = await apiClient.post<SubmitAnswerOut>(
    `/practice/sessions/${sessionId}/answers`,
    payload
  );
  return response.data;
}

export async function finishSession(
  sessionId: number
): Promise<PracticeSessionFinishOut> {
  const response = await apiClient.post<PracticeSessionFinishOut>(
    `/practice/sessions/${sessionId}/finish`
  );
  return response.data;
}
