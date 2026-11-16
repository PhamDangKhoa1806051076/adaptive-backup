import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRef, useState } from "react";
import { useNavigate } from "react-router-dom";
import { getSubjects } from "../../api/content";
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
  RecommendationOut,
} from "../../api/types";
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

function getActionButtonLabel(
  rec: RecommendationOut,
  isRankZero: boolean
): string {
  if (rec.action === "resume") {
    return "Làm tiếp";
  }
  if (rec.action === "lesson") {
    return "Xem bài giảng";
  }
  return isRankZero ? "Luyện thông minh" : "Luyện kỹ năng";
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

  const [pendingConfirm, setPendingConfirm] =
    useState<PendingSessionConfirm | null>(null);
  const [activeStartSource, setActiveStartSource] = useState<string | null>(
    null
  );

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });

  const subjects = subjectsQuery.data ?? [];
  const firstSubject = subjects[0] ?? null;

  const recommendationsQuery = useQuery({
    queryKey: queryKeys.recommendations(firstSubject?.id ?? 0),
    queryFn: () =>
      firstSubject
        ? getRecommendations(firstSubject.id)
        : Promise.resolve<RecommendationOut[]>([]),
    enabled: firstSubject !== null,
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
    subjectsQuery.isPending ||
    (firstSubject !== null && recommendationsQuery.isPending);

  const hasInitialSubjectsError = subjectsQuery.isError && !subjectsQuery.data;
  const hasInitialRecsError =
    firstSubject !== null &&
    recommendationsQuery.isError &&
    !recommendationsQuery.data;
  const hasInitialError = hasInitialSubjectsError || hasInitialRecsError;

  const hasBackgroundError =
    !isInitialPending &&
    !hasInitialError &&
    (subjectsQuery.isError ||
      (firstSubject !== null && recommendationsQuery.isError));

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

    if (firstSubject === null) {
      return;
    }

    const isRankZero = rec.rank === 0;
    const payload: PracticeSessionCreateIn = isRankZero
      ? {
          subject_id: firstSubject.id,
          mode: "adaptive",
          size: DEFAULT_ADAPTIVE_SIZE,
        }
      : {
          subject_id: firstSubject.id,
          mode: "practice",
          skill_ids: rec.skill_id !== null ? [rec.skill_id] : undefined,
          size: DEFAULT_ADAPTIVE_SIZE,
        };

    requestStartSession(payload, rec.id, `rec-${rec.id}`);
  };

  const handleSeparateAdaptiveClick = () => {
    if (firstSubject === null) {
      return;
    }
    requestStartSession(
      {
        subject_id: firstSubject.id,
        mode: "adaptive",
        size: DEFAULT_ADAPTIVE_SIZE,
      },
      null,
      "adaptive"
    );
  };

  const handleRefresh = () => {
    setPendingConfirm(null);
    if (startMutation.isError) {
      startMutation.reset();
    }
    if (subjectsQuery.isError || subjects.length === 0) {
      void subjectsQuery.refetch();
    }
    if (firstSubject !== null) {
      void recommendationsQuery.refetch();
    }
  };

  const handleRetryInitialError = () => {
    if (hasInitialSubjectsError) {
      void subjectsQuery.refetch();
      return;
    }
    if (firstSubject !== null) {
      void recommendationsQuery.refetch();
    }
  };

  const handleRetryBackgroundError = () => {
    if (subjectsQuery.isError) {
      void subjectsQuery.refetch();
    }
    if (firstSubject !== null && recommendationsQuery.isError) {
      void recommendationsQuery.refetch();
    }
  };

  const mainRec = sortedRecommendations[0];
  const altRecs = sortedRecommendations.slice(1);
  const showSeparateAdaptiveButton =
    firstSubject !== null &&
    mainRec !== undefined &&
    !(mainRec.rank === 0 && mainRec.action === "practice");

  return (
    <Card
      title="Nên học tiếp"
      description={firstSubject ? `Môn học: ${firstSubject.name}` : undefined}
      headerAction={
        !isInitialPending && !hasInitialError ? (
          <Button
            variant="outline"
            size="sm"
            disabled={startMutation.isPending}
            isLoading={
              subjectsQuery.isFetching || recommendationsQuery.isFetching
            }
            loadingText="Đang làm mới..."
            onClick={handleRefresh}
          >
            Làm mới
          </Button>
        ) : undefined
      }
    >
      {isInitialPending ? (
        <div className="flex items-center gap-3 py-4 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải gợi ý học tập...
          </span>
        </div>
      ) : hasInitialError ? (
        <div className="space-y-4">
          <Alert
            variant="error"
            title={
              hasInitialSubjectsError
                ? "Không thể tải danh sách môn học"
                : "Không thể tải gợi ý học tập"
            }
          >
            {extractApiErrorMessage(
              hasInitialSubjectsError
                ? subjectsQuery.error
                : recommendationsQuery.error,
              hasInitialSubjectsError
                ? "Đã xảy ra lỗi khi tải danh sách môn học. Vui lòng thử lại."
                : "Đã xảy ra lỗi khi tải gợi ý học tập. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={handleRetryInitialError}
            isLoading={
              hasInitialSubjectsError
                ? subjectsQuery.isFetching
                : recommendationsQuery.isFetching
            }
            loadingText="Đang thử lại..."
          >
            Thử lại
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          {hasBackgroundError ? (
            <Alert
              variant="error"
              title="Không thể làm mới gợi ý học tập"
              action={
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleRetryBackgroundError}
                  isLoading={
                    subjectsQuery.isFetching || recommendationsQuery.isFetching
                  }
                  loadingText="Đang thử..."
                >
                  Thử lại
                </Button>
              }
            >
              {extractApiErrorMessage(
                subjectsQuery.isError
                  ? subjectsQuery.error
                  : recommendationsQuery.error,
                "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
              )}
            </Alert>
          ) : null}

          {subjects.length === 0 || sortedRecommendations.length === 0 ? (
            <p className="text-sm text-slate-600">
              Chưa có gợi ý học tập nào.
            </p>
          ) : (
            <>
              <div className="space-y-4 rounded-xl border border-indigo-200 bg-indigo-50/40 p-4 sm:p-5">
                <div className="space-y-1.5">
                  <h3 className="min-w-0 break-words text-base font-semibold text-slate-900">
                    {mainRec.skill_name ?? "Phiên đang thực hiện"}
                  </h3>
                  <p className="break-words text-sm text-slate-700">
                    {mainRec.message}
                  </p>
                </div>

                {mainRec.p_mastery !== null ? (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2 text-xs sm:text-sm">
                      <span className="text-slate-600">Mức độ thành thạo</span>
                      <span className="font-semibold tabular-nums text-slate-900">
                        {`${toPercentage(mainRec.p_mastery)}%`}
                      </span>
                    </div>
                    <div
                      className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
                      role="progressbar"
                      aria-valuenow={toPercentage(mainRec.p_mastery)}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={
                        mainRec.skill_name
                          ? `Mức độ thành thạo ${mainRec.skill_name}`
                          : "Mức độ thành thạo"
                      }
                    >
                      <div
                        className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                        style={{ width: `${toPercentage(mainRec.p_mastery)}%` }}
                      />
                    </div>
                  </div>
                ) : null}

                <div>
                  <Button
                    variant="primary"
                    size="md"
                    className="w-full sm:w-auto"
                    disabled={isRecommendationActionDisabled(
                      mainRec,
                      startMutation.isPending
                    )}
                    isLoading={
                      startMutation.isPending &&
                      activeStartSource === `rec-${mainRec.id}`
                    }
                    loadingText="Đang tạo phiên..."
                    onClick={() => handleRecommendationClick(mainRec)}
                  >
                    {getActionButtonLabel(mainRec, mainRec.rank === 0)}
                  </Button>
                </div>
              </div>

              {altRecs.length > 0 ? (
                <div className="space-y-2.5">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-slate-500">
                    Lựa chọn khác
                  </h4>
                  <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
                    {altRecs.map((rec) => (
                      <li
                        key={rec.id}
                        className="flex flex-col gap-3 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          {rec.skill_name !== null || rec.p_mastery !== null ? (
                            <div className="flex flex-wrap items-center gap-2">
                              {rec.skill_name !== null ? (
                                <span className="min-w-0 break-words text-sm font-semibold text-slate-900">
                                  {rec.skill_name}
                                </span>
                              ) : null}
                              {rec.p_mastery !== null ? (
                                <span className="inline-flex shrink-0 items-center rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-700">
                                  {`${toPercentage(rec.p_mastery)}%`}
                                </span>
                              ) : null}
                            </div>
                          ) : null}
                          <p className="break-words text-sm text-slate-600">
                            {rec.message}
                          </p>
                        </div>

                        <Button
                          size="sm"
                          variant="outline"
                          className="shrink-0 self-start sm:self-center"
                          disabled={isRecommendationActionDisabled(
                            rec,
                            startMutation.isPending
                          )}
                          isLoading={
                            startMutation.isPending &&
                            activeStartSource === `rec-${rec.id}`
                          }
                          loadingText="Đang tạo..."
                          onClick={() => handleRecommendationClick(rec)}
                        >
                          {getActionButtonLabel(rec, rec.rank === 0)}
                        </Button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {showSeparateAdaptiveButton ? (
                <div className="border-t border-slate-100 pt-4">
                  <Button
                    variant="outline"
                    size="md"
                    className="w-full sm:w-auto"
                    disabled={startMutation.isPending}
                    isLoading={
                      startMutation.isPending &&
                      activeStartSource === "adaptive"
                    }
                    loadingText="Đang tạo phiên..."
                    onClick={handleSeparateAdaptiveClick}
                  >
                    Luyện thông minh
                  </Button>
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
                <Alert variant="info" title="Xác nhận tạo phiên mới">
                  <div className="space-y-3">
                    <p>Phiên đang làm sẽ được kết thúc</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        size="sm"
                        variant="primary"
                        disabled={startMutation.isPending}
                        isLoading={startMutation.isPending}
                        loadingText="Đang bắt đầu..."
                        onClick={handleConfirmStart}
                      >
                        Xác nhận bắt đầu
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
            </>
          )}
        </div>
      )}
    </Card>
  );
}
