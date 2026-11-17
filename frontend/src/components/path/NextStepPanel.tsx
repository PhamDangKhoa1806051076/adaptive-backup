import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowRight } from "lucide-react";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { extractApiErrorMessage } from "../../api/errors";
import { startSession } from "../../api/practice";
import { queryKeys } from "../../api/queryKeys";
import {
  acceptRecommendation,
  getRecommendations,
} from "../../api/recommendations";
import type {
  PracticeSessionCreateIn,
  PracticeSessionStartOut,
  ReasonCode,
  RecommendationOut,
} from "../../api/types";
import { useSubject } from "../../context/useSubject";
import { toPercentage } from "../../lib/format";
import { Alert } from "../ui/Alert";
import { Button } from "../ui/Button";
import { Card } from "../ui/Card";
import { Spinner } from "../ui/Spinner";

const DEFAULT_ADAPTIVE_SIZE = 10;

interface PendingSessionConfirm {
  payload: PracticeSessionCreateIn;
  recommendationId: number | null;
  sourceKey: string;
}

const REASON_LABELS: Record<ReasonCode, { label: string; className: string }> =
  {
    RESUME: {
      label: "Đang làm dở",
      className: "bg-amber-50 text-amber-700",
    },
    STUCK: {
      label: "Cần xem lại bài",
      className: "bg-rose-50 text-rose-700",
    },
    REVIEW_DUE: {
      label: "Đến hạn ôn",
      className: "bg-indigo-50 text-indigo-700",
    },
    CONTINUE: {
      label: "Đang học",
      className: "bg-indigo-50 text-indigo-700",
    },
    NEW_LESSON: {
      label: "Bài mới",
      className: "bg-emerald-50 text-emerald-700",
    },
    WEAKEST: {
      label: "Cần luyện thêm",
      className: "bg-slate-100 text-slate-700",
    },
    EARLY_REVIEW: {
      label: "Ôn củng cố",
      className: "bg-slate-100 text-slate-700",
    },
  };

function getActionButtonLabel(
  rec: RecommendationOut,
  isRankZero: boolean
): string {
  if (rec.action === "resume") {
    return "Làm tiếp";
  }
  if (rec.action === "lesson") {
    return "Học bài";
  }
  return isRankZero ? "Luyện theo lộ trình" : "Luyện kỹ năng";
}

function isRecommendationActionDisabled(
  rec: RecommendationOut,
  isMutationPending: boolean
): boolean {
  if (isMutationPending) {
    return true;
  }
  if (rec.action === "resume") {
    return rec.session_id === null;
  }
  if (rec.action === "lesson") {
    return rec.lesson_id === null;
  }
  return false;
}

export function NextStepPanel() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const startInFlightRef = useRef(false);

  const {
    subjects,
    selectedSubject,
    isPending: isSubjectsPending,
    isFetching: isSubjectsFetching,
    isError: isSubjectsError,
    error: subjectsError,
    refetchSubjects,
  } = useSubject();

  const [pendingConfirm, setPendingConfirm] =
    useState<PendingSessionConfirm | null>(null);
  const [activeStartSource, setActiveStartSource] = useState<string | null>(
    null
  );

  const recommendationsQuery = useQuery({
    queryKey: queryKeys.recommendations(selectedSubject?.id ?? 0),
    queryFn: () =>
      selectedSubject
        ? getRecommendations(selectedSubject.id)
        : Promise.resolve<RecommendationOut[]>([]),
    enabled: selectedSubject !== null,
  });

  const startMutation = useMutation<
    PracticeSessionStartOut,
    unknown,
    PracticeSessionCreateIn
  >({
    mutationFn: startSession,
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      navigate(`/practice/sessions/${res.session.id}`);
    },
    onSettled: () => {
      startInFlightRef.current = false;
      setActiveStartSource(null);
    },
  });

  const recommendations = recommendationsQuery.data ?? [];
  const sortedRecommendations = [...recommendations].sort(
    (a, b) => a.rank - b.rank
  );
  const hasResumeRecommendation = recommendations.some(
    (rec) => rec.action === "resume"
  );

  const isInitialPending =
    isSubjectsPending ||
    (selectedSubject !== null && recommendationsQuery.isPending);

  const hasInitialSubjectsError = isSubjectsError && subjects.length === 0;
  const hasInitialRecsError =
    selectedSubject !== null &&
    recommendationsQuery.isError &&
    !recommendationsQuery.data;
  const hasInitialError = hasInitialSubjectsError || hasInitialRecsError;

  const executeStartSession = (
    payload: PracticeSessionCreateIn,
    recommendationId: number | null,
    sourceKey: string
  ) => {
    if (startInFlightRef.current || startMutation.isPending) {
      return;
    }
    startInFlightRef.current = true;
    setPendingConfirm(null);
    setActiveStartSource(sourceKey);
    if (recommendationId !== null) {
      void acceptRecommendation(recommendationId).catch(() => {});
    }
    startMutation.mutate(payload);
  };

  const requestStartSession = (
    payload: PracticeSessionCreateIn,
    recommendationId: number | null,
    sourceKey: string
  ) => {
    if (startInFlightRef.current || startMutation.isPending) {
      return;
    }
    if (startMutation.isError) {
      startMutation.reset();
    }
    if (hasResumeRecommendation) {
      setPendingConfirm({ payload, recommendationId, sourceKey });
      return;
    }
    executeStartSession(payload, recommendationId, sourceKey);
  };

  const handleConfirmStart = () => {
    if (!pendingConfirm) {
      return;
    }
    executeStartSession(
      pendingConfirm.payload,
      pendingConfirm.recommendationId,
      pendingConfirm.sourceKey
    );
  };

  const handleRecommendationClick = (rec: RecommendationOut) => {
    if (startInFlightRef.current || startMutation.isPending) {
      return;
    }

    if (rec.action === "resume") {
      if (rec.session_id === null) {
        return;
      }
      setPendingConfirm(null);
      void acceptRecommendation(rec.id).catch(() => {});
      navigate(`/practice/sessions/${rec.session_id}`);
      return;
    }

    if (rec.action === "lesson") {
      if (rec.lesson_id === null) {
        return;
      }
      setPendingConfirm(null);
      void acceptRecommendation(rec.id).catch(() => {});
      navigate(`/lessons/${rec.lesson_id}`);
      return;
    }

    if (selectedSubject === null) {
      return;
    }

    const isRankZero = rec.rank === 0;
    const payload: PracticeSessionCreateIn = isRankZero
      ? {
          subject_id: selectedSubject.id,
          mode: "adaptive",
          size: DEFAULT_ADAPTIVE_SIZE,
        }
      : {
          subject_id: selectedSubject.id,
          mode: "practice",
          skill_ids: rec.skill_id !== null ? [rec.skill_id] : undefined,
          size: DEFAULT_ADAPTIVE_SIZE,
        };

    requestStartSession(payload, rec.id, `rec-${rec.id}`);
  };

  const handleSeparateAdaptiveClick = () => {
    if (selectedSubject === null) {
      return;
    }
    requestStartSession(
      {
        subject_id: selectedSubject.id,
        mode: "adaptive",
        size: DEFAULT_ADAPTIVE_SIZE,
      },
      null,
      "adaptive"
    );
  };

  const handleRetryInitialError = () => {
    if (hasInitialSubjectsError) {
      void refetchSubjects();
      return;
    }
    if (selectedSubject !== null) {
      void recommendationsQuery.refetch();
    }
  };

  const mainRec = sortedRecommendations[0];
  const altRecs = sortedRecommendations.slice(1);
  const showSeparateAdaptiveButton =
    selectedSubject !== null &&
    mainRec !== undefined &&
    !(mainRec.rank === 0 && mainRec.action === "practice");

  return (
    <Card className="h-full" title="Học tiếp">
      {isInitialPending ? (
        <div className="flex items-center gap-2.5 py-6 text-slate-500">
          <Spinner size="sm" className="text-indigo-600" />
          <span className="text-sm">Đang tải lộ trình...</span>
        </div>
      ) : hasInitialError ? (
        <div className="space-y-3">
          <Alert variant="error">
            {extractApiErrorMessage(
              hasInitialSubjectsError
                ? subjectsError
                : recommendationsQuery.error,
              "Không thể tải gợi ý lộ trình."
            )}
          </Alert>
          <Button
            size="sm"
            onClick={handleRetryInitialError}
            isLoading={
              hasInitialSubjectsError
                ? isSubjectsFetching
                : recommendationsQuery.isFetching
            }
          >
            Thử lại
          </Button>
        </div>
      ) : subjects.length === 0 || sortedRecommendations.length === 0 ? (
        <p className="py-4 text-sm text-slate-500">
          Chưa có gợi ý học tập cho môn này.
        </p>
      ) : (
        <div className="space-y-4">
          {(() => {
            const badge = REASON_LABELS[mainRec.reason_code];
            const mainMasteryPct =
              mainRec.p_mastery !== null
                ? toPercentage(mainRec.p_mastery)
                : null;

            return (
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`inline-flex items-center rounded-md px-2 py-0.5 text-xs font-medium ${badge.className}`}
                  >
                    {badge.label}
                  </span>
                  {mainMasteryPct !== null ? (
                    <span className="text-xs font-medium text-slate-500 tabular-nums">
                      {`Mức nắm vững: ${mainMasteryPct}%`}
                    </span>
                  ) : null}
                </div>

                <div>
                  <h3 className="text-base font-bold text-slate-900">
                    {mainRec.skill_name ?? "Phiên luyện tập đang mở"}
                  </h3>
                  <p className="mt-0.5 text-sm text-slate-600">
                    {mainRec.message}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-1">
                  <Button
                    variant="primary"
                    size="sm"
                    disabled={isRecommendationActionDisabled(
                      mainRec,
                      startMutation.isPending
                    )}
                    isLoading={
                      startMutation.isPending &&
                      activeStartSource === `rec-${mainRec.id}`
                    }
                    onClick={() => handleRecommendationClick(mainRec)}
                  >
                    <span>
                      {getActionButtonLabel(mainRec, mainRec.rank === 0)}
                    </span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>

                  {showSeparateAdaptiveButton ? (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={startMutation.isPending}
                      isLoading={
                        startMutation.isPending &&
                        activeStartSource === "adaptive"
                      }
                      onClick={handleSeparateAdaptiveClick}
                    >
                      Luyện theo lộ trình (10 câu)
                    </Button>
                  ) : null}
                </div>
              </div>
            );
          })()}

          {altRecs.length > 0 ? (
            <div className="space-y-1.5">
              <p className="text-xs font-medium text-slate-400">
                Lựa chọn khác
              </p>
              <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                {altRecs.map((rec) => {
                  const badge = REASON_LABELS[rec.reason_code];
                  return (
                    <li
                      key={rec.id}
                      className="flex items-center justify-between gap-3 px-3.5 py-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span
                            className={`inline-block rounded px-1.5 py-0.5 text-[11px] font-medium ${badge.className}`}
                          >
                            {badge.label}
                          </span>
                          <span className="truncate text-sm font-medium text-slate-800">
                            {rec.skill_name ?? rec.message}
                          </span>
                        </div>
                      </div>
                      <Button
                        size="sm"
                        variant="ghost"
                        disabled={isRecommendationActionDisabled(
                          rec,
                          startMutation.isPending
                        )}
                        isLoading={
                          startMutation.isPending &&
                          activeStartSource === `rec-${rec.id}`
                        }
                        onClick={() => handleRecommendationClick(rec)}
                        className="shrink-0 text-xs text-indigo-600 hover:text-indigo-700"
                      >
                        {getActionButtonLabel(rec, rec.rank === 0)}
                      </Button>
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}

          {startMutation.isError ? (
            <Alert variant="error">
              {extractApiErrorMessage(
                startMutation.error,
                "Không thể tạo phiên luyện tập."
              )}
            </Alert>
          ) : null}

          {pendingConfirm ? (
            <Alert variant="info" title="Đóng phiên đang làm?">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  Phiên chưa hoàn thành sẽ được kết thúc để tạo phiên mới.
                </span>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={startMutation.isPending}
                    isLoading={startMutation.isPending}
                    onClick={handleConfirmStart}
                  >
                    Đồng ý
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={startMutation.isPending}
                    onClick={() => setPendingConfirm(null)}
                  >
                    Hủy
                  </Button>
                </div>
              </div>
            </Alert>
          ) : null}
        </div>
      )}
    </Card>
  );
}
