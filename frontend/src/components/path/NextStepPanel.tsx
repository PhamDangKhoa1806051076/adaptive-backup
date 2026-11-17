import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Clock,
  Play,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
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

interface ReasonBadgeConfig {
  label: string;
  badgeClass: string;
  Icon: typeof Sparkles;
}

const REASON_CODE_CONFIG: Record<ReasonCode, ReasonBadgeConfig> = {
  RESUME: {
    label: "Phiên đang thực hiện",
    badgeClass:
      "bg-amber-50 text-amber-800 ring-1 ring-inset ring-amber-500/25",
    Icon: Play,
  },
  STUCK: {
    label: "Cần củng cố lý thuyết",
    badgeClass: "bg-rose-50 text-rose-700 ring-1 ring-inset ring-rose-500/20",
    Icon: AlertTriangle,
  },
  REVIEW_DUE: {
    label: "Đến hạn ôn tập",
    badgeClass:
      "bg-violet-50 text-violet-700 ring-1 ring-inset ring-violet-500/20",
    Icon: Clock,
  },
  CONTINUE: {
    label: "Tiếp tục lộ trình",
    badgeClass:
      "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-500/20",
    Icon: TrendingUp,
  },
  NEW_LESSON: {
    label: "Bài giảng mới",
    badgeClass:
      "bg-teal-50 text-teal-700 ring-1 ring-inset ring-teal-500/20",
    Icon: BookOpen,
  },
  WEAKEST: {
    label: "Ưu tiên cải thiện",
    badgeClass:
      "bg-orange-50 text-orange-700 ring-1 ring-inset ring-orange-500/20",
    Icon: Target,
  },
  EARLY_REVIEW: {
    label: "Ôn tập củng cố",
    badgeClass: "bg-sky-50 text-sky-700 ring-1 ring-inset ring-sky-500/20",
    Icon: RotateCcw,
  },
};

function getActionButtonLabel(
  rec: RecommendationOut,
  isRankZero: boolean
): string {
  if (rec.action === "resume") {
    return "Làm tiếp phiên";
  }
  if (rec.action === "lesson") {
    return "Học bài giảng";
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

  const hasBackgroundError =
    !isInitialPending &&
    !hasInitialError &&
    (isSubjectsError ||
      (selectedSubject !== null && recommendationsQuery.isError));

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

  const handleRefresh = () => {
    setPendingConfirm(null);
    if (startMutation.isError) {
      startMutation.reset();
    }
    if (isSubjectsError || subjects.length === 0) {
      void refetchSubjects();
    }
    if (selectedSubject !== null) {
      void recommendationsQuery.refetch();
    }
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

  const handleRetryBackgroundError = () => {
    if (isSubjectsError) {
      void refetchSubjects();
    }
    if (selectedSubject !== null && recommendationsQuery.isError) {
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
    <Card
      className="h-full"
      icon={<Sparkles className="h-5 w-5" aria-hidden="true" />}
      title="Đề xuất học tập thông minh (AI)"
      description={
        selectedSubject
          ? `Lộ trình tối ưu theo mô hình BKT cho ${selectedSubject.name}`
          : "Gợi ý bước học tiếp theo dựa trên năng lực thực tế."
      }
      headerAction={
        !isInitialPending && !hasInitialError ? (
          <Button
            variant="outline"
            size="sm"
            disabled={startMutation.isPending}
            isLoading={isSubjectsFetching || recommendationsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={handleRefresh}
          >
            <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Làm mới</span>
          </Button>
        ) : undefined
      }
    >
      {isInitialPending ? (
        <div className="flex items-center gap-3 py-8 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang phân tích dữ liệu năng lực và tạo gợi ý học tập...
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
                ? subjectsError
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
                ? isSubjectsFetching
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
                    isSubjectsFetching || recommendationsQuery.isFetching
                  }
                  loadingText="Đang thử..."
                >
                  Thử lại
                </Button>
              }
            >
              {extractApiErrorMessage(
                isSubjectsError ? subjectsError : recommendationsQuery.error,
                "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
              )}
            </Alert>
          ) : null}

          {subjects.length === 0 || sortedRecommendations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 bg-slate-50/60 p-6 text-center">
              <p className="text-sm font-medium text-slate-600">
                Chưa có gợi ý học tập nào cho môn học này.
              </p>
            </div>
          ) : (
            <>
              {(() => {
                const reasonCfg = REASON_CODE_CONFIG[mainRec.reason_code];
                const ReasonIcon = reasonCfg.Icon;
                const mainMasteryPct =
                  mainRec.p_mastery !== null
                    ? toPercentage(mainRec.p_mastery)
                    : null;

                return (
                  <div className="relative overflow-hidden rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-violet-50/50 p-5 shadow-xs">
                    <div className="space-y-4">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-bold ${reasonCfg.badgeClass}`}
                        >
                          <ReasonIcon className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>{reasonCfg.label}</span>
                        </span>
                        <span className="rounded-full bg-indigo-600/10 px-2.5 py-0.5 text-[11px] font-bold uppercase tracking-wider text-indigo-700">
                          Ưu tiên #1
                        </span>
                      </div>

                      <div className="space-y-1.5">
                        <h3 className="min-w-0 break-words text-lg font-extrabold tracking-tight text-slate-900">
                          {mainRec.skill_name ?? "Phiên luyện tập đang thực hiện"}
                        </h3>
                        <p className="break-words text-sm leading-relaxed text-slate-600">
                          {mainRec.message}
                        </p>
                      </div>

                      {mainMasteryPct !== null ? (
                        <div className="rounded-xl border border-slate-200/70 bg-white/90 p-3.5">
                          <div className="mb-1.5 flex items-center justify-between gap-2 text-xs">
                            <span className="font-semibold text-slate-600">
                              Mức độ thành thạo hiện tại (BKT)
                            </span>
                            <span className="font-mono text-sm font-bold text-indigo-700 tabular-nums">
                              {`${mainMasteryPct}%`}
                            </span>
                          </div>
                          <div
                            className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
                            role="progressbar"
                            aria-valuenow={mainMasteryPct}
                            aria-valuemin={0}
                            aria-valuemax={100}
                            aria-label={
                              mainRec.skill_name
                                ? `Mức độ thành thạo ${mainRec.skill_name}`
                                : "Mức độ thành thạo"
                            }
                          >
                            <div
                              className="h-full rounded-full bg-gradient-to-r from-indigo-600 to-violet-600 transition-all duration-300"
                              style={{ width: `${mainMasteryPct}%` }}
                            />
                          </div>
                        </div>
                      ) : null}

                      <div className="flex flex-wrap items-center gap-3 pt-1">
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
                          <span>
                            {getActionButtonLabel(mainRec, mainRec.rank === 0)}
                          </span>
                          <ArrowRight className="h-4 w-4" aria-hidden="true" />
                        </Button>

                        {showSeparateAdaptiveButton ? (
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
                            <Sparkles
                              className="h-4 w-4 text-indigo-600"
                              aria-hidden="true"
                            />
                            <span>Luyện thông minh 10 câu</span>
                          </Button>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })()}

              {altRecs.length > 0 ? (
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h4 className="text-xs font-bold uppercase tracking-wider text-slate-400">
                      Gợi ý bổ sung ({altRecs.length})
                    </h4>
                  </div>
                  <ul className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-slate-50/40">
                    {altRecs.map((rec) => {
                      const reasonCfg = REASON_CODE_CONFIG[rec.reason_code];
                      const ReasonIcon = reasonCfg.Icon;
                      return (
                        <li
                          key={rec.id}
                          className="flex flex-col gap-3 px-4 py-3.5 transition-colors hover:bg-white sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0 flex-1 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span
                                className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-semibold ${reasonCfg.badgeClass}`}
                              >
                                <ReasonIcon
                                  className="h-3 w-3"
                                  aria-hidden="true"
                                />
                                {reasonCfg.label}
                              </span>
                              {rec.skill_name !== null ? (
                                <span className="min-w-0 break-words text-sm font-bold text-slate-900">
                                  {rec.skill_name}
                                </span>
                              ) : null}
                              {rec.p_mastery !== null ? (
                                <span className="inline-flex shrink-0 items-center rounded-md bg-slate-100 px-2 py-0.5 font-mono text-xs font-semibold tabular-nums text-slate-700">
                                  {`${toPercentage(rec.p_mastery)}%`}
                                </span>
                              ) : null}
                            </div>
                            <p className="break-words text-xs text-slate-600 sm:text-sm">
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
                            <span>
                              {getActionButtonLabel(rec, rec.rank === 0)}
                            </span>
                            <ArrowRight
                              className="h-3.5 w-3.5"
                              aria-hidden="true"
                            />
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
                <Alert variant="info" title="Xác nhận tạo phiên mới">
                  <div className="space-y-3">
                    <p>
                      Bạn đang có một phiên luyện tập chưa hoàn thành. Nếu bắt
                      đầu phiên mới, phiên đang làm sẽ được kết thúc.
                    </p>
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
