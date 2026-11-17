import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  CheckCircle2,
  CheckSquare,
  History,
  PlayCircle,
  RefreshCw,
  SlidersHorizontal,
  Sparkles,
  Square,
  Target,
  Zap,
} from "lucide-react";
import { useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getSkills } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getMastery } from "../api/mastery";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
  MasteryStatus,
  PracticeMode,
  PracticeSessionCreateIn,
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
} from "../api/types";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";
import { formatDateTimeHCM, toPercentage } from "../lib/format";

const QUESTION_COUNT_PRESETS = [5, 10, 15, 20] as const;
const DEFAULT_QUESTION_COUNT = 10;
const MIN_QUESTION_COUNT = 1;
const MAX_QUESTION_COUNT = 100;

const SESSION_MODE_BADGES: Record<
  PracticeMode,
  { label: string; badgeClass: string }
> = {
  adaptive: {
    label: "Luyện thông minh",
    badgeClass:
      "bg-indigo-50 text-indigo-700 ring-1 ring-inset ring-indigo-500/20",
  },
  practice: {
    label: "Theo kỹ năng",
    badgeClass:
      "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
  },
};

const MASTERY_BADGE_CLASSES: Record<MasteryStatus, string> = {
  not_started: "bg-slate-100 text-slate-600",
  learning: "bg-amber-50 text-amber-700",
  mastered: "bg-emerald-50 text-emerald-700",
};

function parsePositiveSkillId(rawValue: string | null): number | null {
  if (!rawValue || !/^\d+$/.test(rawValue)) {
    return null;
  }
  const parsed = Number(rawValue);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function parseSessionSize(rawValue: string): number | null {
  const trimmed = rawValue.trim();
  if (!/^\d+$/.test(trimmed)) {
    return null;
  }
  const parsed = Number(trimmed);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < MIN_QUESTION_COUNT ||
    parsed > MAX_QUESTION_COUNT
  ) {
    return null;
  }
  return parsed;
}

export function PracticeSetup() {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const queryClient = useQueryClient();
  const sizeInputId = useId();
  const startInFlightRef = useRef(false);

  const skillIdFromQuery = parsePositiveSkillId(searchParams.get("skill"));

  const {
    subjects,
    selectedSubject,
    effectiveSubjectId,
    setSelectedSubjectId,
    isPending: isSubjectsPending,
    isFetching: isSubjectsFetching,
    isError: isSubjectsError,
    error: subjectsError,
    refetchSubjects,
  } = useSubject();

  const [practiceMode, setPracticeMode] = useState<PracticeMode>("practice");
  const [customSkillIdsBySubject, setCustomSkillIdsBySubject] = useState<
    Record<number, number[]>
  >({});
  const [sizeInput, setSizeInput] = useState<string>(
    String(DEFAULT_QUESTION_COUNT)
  );
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const skillsQuery = useQuery({
    queryKey: queryKeys.skills(effectiveSubjectId ?? 0),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return getSkills(effectiveSubjectId);
    },
    enabled: effectiveSubjectId !== null,
  });

  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(effectiveSubjectId ?? 0),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return getMastery(effectiveSubjectId);
    },
    enabled: effectiveSubjectId !== null,
  });

  const activeSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "active",
      limit: 1,
    }),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return listSessions({
        subject_id: effectiveSubjectId,
        status: "active",
        limit: 1,
      });
    },
    enabled: effectiveSubjectId !== null,
  });

  const finishedSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "finished",
      limit: 10,
    }),
    queryFn: () => {
      if (effectiveSubjectId === null) {
        return Promise.resolve([]);
      }
      return listSessions({
        subject_id: effectiveSubjectId,
        status: "finished",
        limit: 10,
      });
    },
    enabled: effectiveSubjectId !== null,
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
    },
  });

  const skills = skillsQuery.data ?? [];
  const masteryBySkillId = new Map(
    (masteryQuery.data ?? []).map((m) => [m.skill_id, m])
  );
  const validSkillIds = new Set(skills.map((skill) => skill.id));
  const defaultSkillIds =
    skillIdFromQuery !== null && validSkillIds.has(skillIdFromQuery)
      ? [skillIdFromQuery]
      : skills.map((skill) => skill.id);
  const rawCustomSkillIds =
    effectiveSubjectId !== null
      ? customSkillIdsBySubject[effectiveSubjectId]
      : undefined;
  const selectedSkillIds =
    rawCustomSkillIds !== undefined
      ? rawCustomSkillIds.filter((id) => validSkillIds.has(id))
      : defaultSkillIds;
  const selectedSkillIdSet = new Set(selectedSkillIds);

  const parsedSize = parseSessionSize(sizeInput);
  const activeSession: PracticeSessionSummaryOut | null =
    activeSessionsQuery.data?.[0] ?? null;
  const finishedSessions = finishedSessionsQuery.data ?? [];

  const resetFormFeedback = () => {
    setConfirmReplace(false);
    setValidationError(null);
    if (startMutation.isError) {
      startMutation.reset();
    }
  };

  const handleSelectSubject = (subjectId: number) => {
    setSelectedSubjectId(subjectId);
    resetFormFeedback();
  };

  const handleToggleSkill = (skillId: number) => {
    if (effectiveSubjectId === null) {
      return;
    }
    resetFormFeedback();
    setCustomSkillIdsBySubject((prev) => {
      const current = prev[effectiveSubjectId] ?? defaultSkillIds;
      const filteredCurrent = current.filter((id) => validSkillIds.has(id));
      const next = filteredCurrent.includes(skillId)
        ? filteredCurrent.filter((id) => id !== skillId)
        : [...filteredCurrent, skillId];
      return {
        ...prev,
        [effectiveSubjectId]: next,
      };
    });
  };

  const handleSelectAllSkills = () => {
    if (effectiveSubjectId === null) {
      return;
    }
    resetFormFeedback();
    setCustomSkillIdsBySubject((prev) => ({
      ...prev,
      [effectiveSubjectId]: skills.map((skill) => skill.id),
    }));
  };

  const handleSelectWeakSkills = () => {
    if (effectiveSubjectId === null) {
      return;
    }
    resetFormFeedback();
    const weakIds = skills
      .filter((skill) => {
        const m = masteryBySkillId.get(skill.id);
        return !m || m.status !== "mastered";
      })
      .map((s) => s.id);
    setCustomSkillIdsBySubject((prev) => ({
      ...prev,
      [effectiveSubjectId]:
        weakIds.length > 0 ? weakIds : skills.map((s) => s.id),
    }));
  };

  const handleDeselectAllSkills = () => {
    if (effectiveSubjectId === null) {
      return;
    }
    resetFormFeedback();
    setCustomSkillIdsBySubject((prev) => ({
      ...prev,
      [effectiveSubjectId]: [],
    }));
  };

  const handleSelectPresetSize = (preset: number) => {
    setSizeInput(String(preset));
    resetFormFeedback();
  };

  const handleSizeInputChange = (value: string) => {
    setSizeInput(value);
    resetFormFeedback();
  };

  const validateBeforeStart = (): number | null => {
    if (effectiveSubjectId === null) {
      setValidationError("Vui lòng chọn môn học.");
      return null;
    }
    if (practiceMode === "practice" && selectedSkillIds.length === 0) {
      setValidationError("Vui lòng chọn ít nhất 1 kỹ năng để luyện tập.");
      return null;
    }
    if (parsedSize === null) {
      setValidationError(
        `Số lượng câu hỏi phải là số nguyên từ ${MIN_QUESTION_COUNT} đến ${MAX_QUESTION_COUNT}.`
      );
      return null;
    }
    return parsedSize;
  };

  const executeStartMutation = (validSize: number) => {
    if (effectiveSubjectId === null) {
      return;
    }
    if (startInFlightRef.current || startMutation.isPending) {
      return;
    }
    startInFlightRef.current = true;
    setConfirmReplace(false);
    setValidationError(null);

    if (practiceMode === "adaptive") {
      startMutation.mutate({
        subject_id: effectiveSubjectId,
        mode: "adaptive",
        size: validSize,
      });
      return;
    }

    startMutation.mutate({
      subject_id: effectiveSubjectId,
      mode: "practice",
      skill_ids:
        selectedSkillIds.length === skills.length ? null : selectedSkillIds,
      size: validSize,
    });
  };

  const handlePrimaryStartClick = () => {
    if (startMutation.isError) {
      startMutation.reset();
    }
    const validSize = validateBeforeStart();
    if (validSize === null) {
      return;
    }

    if (activeSession !== null && !confirmReplace) {
      setConfirmReplace(true);
      return;
    }

    executeStartMutation(validSize);
  };

  const handleConfirmReplaceClick = () => {
    if (startMutation.isError) {
      startMutation.reset();
    }
    const validSize = validateBeforeStart();
    if (validSize === null) {
      return;
    }
    executeStartMutation(validSize);
  };

  if (isSubjectsPending) {
    return (
      <Card title="Thiết lập phiên luyện tập">
        <div className="flex items-center gap-3 py-8 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải danh sách môn học...
          </span>
        </div>
      </Card>
    );
  }

  if (isSubjectsError && subjects.length === 0) {
    return (
      <Card title="Thiết lập phiên luyện tập">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải danh sách môn học">
            {extractApiErrorMessage(
              subjectsError,
              "Đã xảy ra lỗi khi tải danh sách môn học. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={() => void refetchSubjects()}
            isLoading={isSubjectsFetching}
            loadingText="Đang thử lại..."
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  if (subjects.length === 0) {
    return (
      <Card
        title="Thiết lập phiên luyện tập"
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={isSubjectsFetching}
            loadingText="Đang làm mới..."
            onClick={() => void refetchSubjects()}
          >
            Làm mới
          </Button>
        }
      >
        <Alert variant="info">
          Chưa có môn học nào khả dụng để luyện tập.
        </Alert>
      </Card>
    );
  }

  const isStartDisabled =
    startMutation.isPending ||
    skillsQuery.isPending ||
    activeSessionsQuery.isPending ||
    activeSessionsQuery.isError ||
    skills.length === 0 ||
    effectiveSubjectId === null;

  return (
    <div className="space-y-6">
      {activeSessionsQuery.isError ? (
        <Alert
          variant="error"
          title="Không thể kiểm tra phiên đang làm"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void activeSessionsQuery.refetch()}
              isLoading={activeSessionsQuery.isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            activeSessionsQuery.error,
            "Không thể tải trạng thái phiên luyện tập hiện tại."
          )}
        </Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Left Column: Setup Configuration (8/12) */}
        <div className="space-y-6 lg:col-span-8">
          <Card
            icon={<SlidersHorizontal className="h-5 w-5" aria-hidden="true" />}
            title="Thiết lập Phiên Luyện tập"
            description={
              selectedSubject
                ? `Môn học: ${selectedSubject.name}`
                : "Chọn chế độ luyện tập, kỹ năng trọng tâm và số lượng câu hỏi."
            }
          >
            <div className="space-y-6">
              {subjects.length > 1 ? (
                <div className="space-y-2">
                  <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                    Chọn môn học
                  </p>
                  <div
                    role="group"
                    aria-label="Chọn môn học"
                    className="flex flex-wrap gap-2"
                  >
                    {subjects.map((subject) => {
                      const isSelected = subject.id === effectiveSubjectId;
                      return (
                        <Button
                          key={subject.id}
                          size="sm"
                          variant={isSelected ? "primary" : "outline"}
                          aria-pressed={isSelected}
                          disabled={startMutation.isPending}
                          onClick={() => handleSelectSubject(subject.id)}
                        >
                          {subject.name}
                        </Button>
                      );
                    })}
                  </div>
                </div>
              ) : null}

              {/* Mode Selector */}
              <div className="space-y-2.5">
                <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                  1. Chọn chế độ luyện tập
                </p>
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <button
                    type="button"
                    disabled={startMutation.isPending}
                    onClick={() => {
                      setPracticeMode("practice");
                      resetFormFeedback();
                    }}
                    className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                      practiceMode === "practice"
                        ? "border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-600/15"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        practiceMode === "practice"
                          ? "bg-indigo-600 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Target className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-extrabold text-slate-900">
                        Luyện theo kỹ năng
                      </p>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        Chủ động chọn các chuyên đề cụ thể bạn muốn ôn tập.
                      </p>
                    </div>
                  </button>

                  <button
                    type="button"
                    disabled={startMutation.isPending}
                    onClick={() => {
                      setPracticeMode("adaptive");
                      resetFormFeedback();
                    }}
                    className={`flex items-start gap-3.5 rounded-2xl border p-4 text-left transition-all cursor-pointer ${
                      practiceMode === "adaptive"
                        ? "border-indigo-600 bg-indigo-50/50 ring-2 ring-indigo-600/15"
                        : "border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50"
                    }`}
                  >
                    <div
                      className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-xl ${
                        practiceMode === "adaptive"
                          ? "bg-gradient-to-br from-indigo-600 to-violet-600 text-white"
                          : "bg-slate-100 text-slate-600"
                      }`}
                    >
                      <Sparkles className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <p className="text-sm font-extrabold text-slate-900">
                          Luyện thông minh AI
                        </p>
                        <span className="rounded bg-indigo-100 px-1.5 py-0.5 text-[10px] font-bold text-indigo-700">
                          BKT
                        </span>
                      </div>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-500">
                        Tự động phân bổ câu hỏi vào kỹ năng cần cải thiện nhất.
                      </p>
                    </div>
                  </button>
                </div>
              </div>

              {/* Skill Selection (when practiceMode === 'practice') */}
              {practiceMode === "practice" ? (
                <div className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider text-slate-400">
                        2. Chọn kỹ năng luyện tập
                      </p>
                      {skillsQuery.data && skills.length > 0 ? (
                        <p className="mt-0.5 text-xs font-medium text-slate-600">
                          {`Đã chọn ${selectedSkillIds.length}/${skills.length} kỹ năng`}
                        </p>
                      ) : null}
                    </div>

                    {skills.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            startMutation.isPending ||
                            selectedSkillIds.length === skills.length
                          }
                          onClick={handleSelectAllSkills}
                        >
                          <CheckSquare className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Chọn tất cả</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={startMutation.isPending}
                          onClick={handleSelectWeakSkills}
                        >
                          <Zap
                            className="h-3.5 w-3.5 text-amber-600"
                            aria-hidden="true"
                          />
                          <span>Chưa thành thạo</span>
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={
                            startMutation.isPending ||
                            selectedSkillIds.length === 0
                          }
                          onClick={handleDeselectAllSkills}
                        >
                          <Square className="h-3.5 w-3.5" aria-hidden="true" />
                          <span>Bỏ chọn tất cả</span>
                        </Button>
                      </div>
                    ) : null}
                  </div>

                  {skillsQuery.isPending ? (
                    <div className="flex items-center gap-3 py-4 text-slate-600">
                      <Spinner size="md" className="text-indigo-600" />
                      <span className="text-sm font-medium">
                        Đang tải danh sách kỹ năng...
                      </span>
                    </div>
                  ) : skillsQuery.isError && !skillsQuery.data ? (
                    <div className="space-y-3">
                      <Alert
                        variant="error"
                        title="Không thể tải danh sách kỹ năng"
                      >
                        {extractApiErrorMessage(
                          skillsQuery.error,
                          "Đã xảy ra lỗi khi tải danh sách kỹ năng. Vui lòng thử lại."
                        )}
                      </Alert>
                      <Button
                        size="sm"
                        onClick={() => void skillsQuery.refetch()}
                        isLoading={skillsQuery.isFetching}
                        loadingText="Đang thử lại..."
                      >
                        Thử lại
                      </Button>
                    </div>
                  ) : skills.length === 0 ? (
                    <Alert variant="info">
                      Môn học này hiện chưa có kỹ năng nào khả dụng.
                    </Alert>
                  ) : (
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      {skills.map((skill) => {
                        const isChecked = selectedSkillIdSet.has(skill.id);
                        const mastery = masteryBySkillId.get(skill.id);
                        const masteryPct = mastery
                          ? toPercentage(mastery.p_mastery)
                          : null;

                        return (
                          <label
                            key={skill.id}
                            className={`flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-all ${
                              isChecked
                                ? "border-indigo-400 bg-indigo-50/50 shadow-2xs"
                                : "border-slate-200/80 bg-white hover:border-slate-300 hover:bg-slate-50/60"
                            }`}
                          >
                            <input
                              type="checkbox"
                              checked={isChecked}
                              disabled={startMutation.isPending}
                              onChange={() => handleToggleSkill(skill.id)}
                              className="mt-1 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                            />
                            <div className="min-w-0 flex-1 space-y-1.5">
                              <div className="flex items-start justify-between gap-2">
                                <span className="min-w-0 flex-1 break-words text-sm font-bold text-slate-900">
                                  {skill.name}
                                </span>
                                <span className="shrink-0 rounded-md bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold tabular-nums text-slate-600">
                                  {`${skill.question_count} câu`}
                                </span>
                              </div>

                              {mastery && masteryPct !== null ? (
                                <div className="flex items-center justify-between gap-2">
                                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/80">
                                    <div
                                      className={`h-full rounded-full ${
                                        mastery.status === "mastered"
                                          ? "bg-emerald-500"
                                          : mastery.status === "learning"
                                            ? "bg-indigo-600"
                                            : "bg-slate-400"
                                      }`}
                                      style={{ width: `${masteryPct}%` }}
                                    />
                                  </div>
                                  <span
                                    className={`shrink-0 rounded px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums ${MASTERY_BADGE_CLASSES[mastery.status]}`}
                                  >
                                    {`BKT ${masteryPct}%`}
                                  </span>
                                </div>
                              ) : null}
                            </div>
                          </label>
                        );
                      })}
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-50/70 via-white to-violet-50/60 p-4">
                  <div className="flex items-start gap-3">
                    <Sparkles
                      className="mt-0.5 h-5 w-5 shrink-0 text-indigo-600"
                      aria-hidden="true"
                    />
                    <div className="space-y-1 text-xs leading-relaxed text-slate-600 sm:text-sm">
                      <p className="font-bold text-slate-900">
                        Chế độ Luyện thông minh AI (Adaptive BKT) đã bật
                      </p>
                      <p>
                        Hệ thống sẽ tự động phân tích lịch sử làm bài và chọn
                        câu hỏi từ các kỹ năng bạn đang yếu hoặc đến hạn ôn tập
                        để tối ưu tốc độ thành thạo.
                      </p>
                    </div>
                  </div>
                </div>
              )}

              {/* Question Count Selector */}
              <div className="space-y-2.5">
                <label
                  htmlFor={sizeInputId}
                  className="block text-xs font-bold uppercase tracking-wider text-slate-400"
                >
                  {practiceMode === "practice"
                    ? "3. Số lượng câu hỏi"
                    : "2. Số lượng câu hỏi"}
                </label>
                <div className="flex flex-wrap items-center gap-2">
                  {QUESTION_COUNT_PRESETS.map((preset) => {
                    const isSelected = parsedSize === preset;
                    return (
                      <Button
                        key={preset}
                        size="sm"
                        variant={isSelected ? "primary" : "outline"}
                        aria-pressed={isSelected}
                        disabled={startMutation.isPending}
                        onClick={() => handleSelectPresetSize(preset)}
                      >
                        {`${preset} câu`}
                      </Button>
                    );
                  })}
                  <div className="flex items-center gap-2 pl-1">
                    <input
                      id={sizeInputId}
                      type="number"
                      min={MIN_QUESTION_COUNT}
                      max={MAX_QUESTION_COUNT}
                      step={1}
                      value={sizeInput}
                      disabled={startMutation.isPending}
                      onChange={(event) =>
                        handleSizeInputChange(event.target.value)
                      }
                      aria-label="Số lượng câu hỏi tùy chỉnh"
                      className="w-24 rounded-xl border border-slate-300 bg-white px-3 py-1.5 font-mono text-sm font-bold tabular-nums text-slate-900 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50"
                    />
                    <span className="text-xs font-medium text-slate-500">
                      câu (1–100)
                    </span>
                  </div>
                </div>
              </div>

              {validationError ? (
                <Alert variant="error">{validationError}</Alert>
              ) : null}

              {startMutation.isError ? (
                <Alert variant="error">
                  {extractApiErrorMessage(
                    startMutation.error,
                    "Không thể tạo phiên luyện tập."
                  )}
                </Alert>
              ) : null}

              <div className="space-y-3 pt-2">
                <Button
                  fullWidth
                  size="lg"
                  disabled={isStartDisabled}
                  isLoading={startMutation.isPending}
                  loadingText="Đang tạo phiên luyện tập..."
                  onClick={handlePrimaryStartClick}
                >
                  <Sparkles className="h-5 w-5" aria-hidden="true" />
                  <span>Bắt đầu luyện tập</span>
                  <ArrowRight className="h-5 w-5" aria-hidden="true" />
                </Button>

                {confirmReplace && activeSession ? (
                  <Alert variant="info" title="Xác nhận tạo phiên mới">
                    <div className="space-y-3">
                      <p>
                        Phiên đang làm ({activeSession.submitted}/
                        {activeSession.total} câu) sẽ được kết thúc để tạo phiên
                        mới.
                      </p>
                      <div className="flex flex-wrap gap-2">
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={startMutation.isPending}
                          isLoading={startMutation.isPending}
                          loadingText="Đang bắt đầu..."
                          onClick={handleConfirmReplaceClick}
                        >
                          Xác nhận bắt đầu
                        </Button>
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={startMutation.isPending}
                          onClick={() => setConfirmReplace(false)}
                        >
                          Hủy
                        </Button>
                      </div>
                    </div>
                  </Alert>
                ) : null}
              </div>
            </div>
          </Card>
        </div>

        {/* Right Column: Active Session & Recent History (4/12) */}
        <div className="space-y-6 lg:col-span-4">
          {activeSession ? (
            <div className="rounded-2xl border border-indigo-200 bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-700 p-5 text-white shadow-md shadow-indigo-950/10">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-white/15 px-2.5 py-0.5 text-xs font-bold text-white">
                  <PlayCircle className="h-3.5 w-3.5" aria-hidden="true" />
                  Phiên đang thực hiện
                </span>
                <span className="rounded-full bg-white/15 px-2.5 py-0.5 text-[11px] font-semibold text-indigo-100">
                  {SESSION_MODE_BADGES[activeSession.mode].label}
                </span>
              </div>

              <p className="mt-3 text-lg font-extrabold text-white">
                {`Đã làm ${activeSession.submitted}/${activeSession.total} câu hỏi`}
              </p>

              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/20">
                <div
                  className="h-full rounded-full bg-amber-300 transition-all"
                  style={{
                    width: `${
                      activeSession.total > 0
                        ? Math.round(
                            (activeSession.submitted / activeSession.total) *
                              100
                          )
                        : 0
                    }%`,
                  }}
                />
              </div>

              <div className="mt-4">
                <LinkButton
                  to={`/practice/sessions/${activeSession.id}`}
                  fullWidth
                  className="bg-white text-indigo-950 hover:bg-indigo-50"
                >
                  <span>
                    {`Làm tiếp ${activeSession.submitted}/${activeSession.total}`}
                  </span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </LinkButton>
              </div>
            </div>
          ) : null}

          <Card
            icon={<History className="h-5 w-5" aria-hidden="true" />}
            title="Phiên đã hoàn thành"
            description="10 phiên gần nhất của môn học này"
            headerAction={
              <Button
                variant="outline"
                size="sm"
                isLoading={finishedSessionsQuery.isFetching}
                loadingText="Đang làm mới..."
                onClick={() => void finishedSessionsQuery.refetch()}
              >
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
            }
          >
            {finishedSessionsQuery.isPending ? (
              <div className="flex items-center gap-3 py-4 text-slate-600">
                <Spinner size="md" className="text-indigo-600" />
                <span className="text-sm font-medium">
                  Đang tải lịch sử phiên...
                </span>
              </div>
            ) : finishedSessionsQuery.isError && !finishedSessionsQuery.data ? (
              <div className="space-y-3">
                <Alert variant="error" title="Không thể tải lịch sử phiên">
                  {extractApiErrorMessage(
                    finishedSessionsQuery.error,
                    "Đã xảy ra lỗi khi tải danh sách phiên đã hoàn thành."
                  )}
                </Alert>
                <Button
                  size="sm"
                  onClick={() => void finishedSessionsQuery.refetch()}
                  isLoading={finishedSessionsQuery.isFetching}
                  loadingText="Đang thử lại..."
                >
                  Thử lại
                </Button>
              </div>
            ) : finishedSessions.length === 0 ? (
              <Alert variant="info">
                Bạn chưa hoàn thành phiên luyện tập nào cho môn học này.
              </Alert>
            ) : (
              <div className="space-y-3">
                {finishedSessionsQuery.isError ? (
                  <Alert
                    variant="error"
                    title="Không thể làm mới lịch sử phiên"
                    action={
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void finishedSessionsQuery.refetch()}
                        isLoading={finishedSessionsQuery.isFetching}
                        loadingText="Đang thử..."
                      >
                        Thử lại
                      </Button>
                    }
                  >
                    {extractApiErrorMessage(
                      finishedSessionsQuery.error,
                      "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
                    )}
                  </Alert>
                ) : null}

                <ul className="divide-y divide-slate-100">
                  {finishedSessions.map((session) => {
                    const modeBadge = SESSION_MODE_BADGES[session.mode];
                    const accPct =
                      session.total > 0
                        ? Math.round((session.correct / session.total) * 100)
                        : 0;

                    return (
                      <li
                        key={session.id}
                        className="flex flex-col gap-2.5 py-3 first:pt-0 last:pb-0"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-semibold ${modeBadge.badgeClass}`}
                          >
                            {modeBadge.label}
                          </span>
                          <span className="text-xs text-slate-400">
                            {formatDateTimeHCM(
                              session.finished_at ?? session.started_at
                            )}
                          </span>
                        </div>

                        <div className="flex items-center justify-between gap-2">
                          <div className="flex items-center gap-2 text-xs">
                            <span className="inline-flex items-center gap-1 font-mono font-bold text-emerald-700 tabular-nums">
                              <CheckCircle2
                                className="h-3.5 w-3.5"
                                aria-hidden="true"
                              />
                              {`${session.correct}/${session.total} đúng (${accPct}%)`}
                            </span>
                            <span className="text-slate-300">•</span>
                            <span className="font-mono text-slate-500 tabular-nums">
                              {`Đã nộp ${session.submitted}/${session.total}`}
                            </span>
                          </div>

                          <LinkButton
                            to={`/practice/sessions/${session.id}`}
                            variant="outline"
                            size="sm"
                            className="shrink-0"
                          >
                            Xem kết quả
                          </LinkButton>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
