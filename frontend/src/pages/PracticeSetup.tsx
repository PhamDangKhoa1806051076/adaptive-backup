import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getSkills } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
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
import { formatDateTimeHCM } from "../lib/format";

const QUESTION_COUNT_PRESETS = [5, 10, 20] as const;
const DEFAULT_QUESTION_COUNT = 10;
const MIN_QUESTION_COUNT = 1;
const MAX_QUESTION_COUNT = 100;

type SetupTab = "adaptive" | "diagnostic" | "custom";

const SESSION_MODE_LABELS: Record<PracticeMode, string> = {
  adaptive: "Theo lộ trình",
  practice: "Theo kỹ năng",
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
    effectiveSubjectId,
    isPending: isSubjectsPending,
    isFetching: isSubjectsFetching,
    isError: isSubjectsError,
    error: subjectsError,
    refetchSubjects,
  } = useSubject();

  const [activeTab, setActiveTab] = useState<SetupTab>(() =>
    skillIdFromQuery !== null ? "custom" : "adaptive"
  );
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
    queryFn: () =>
      effectiveSubjectId !== null
        ? getSkills(effectiveSubjectId)
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const activeSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "active",
      limit: 1,
    }),
    queryFn: () =>
      effectiveSubjectId !== null
        ? listSessions({
            subject_id: effectiveSubjectId,
            status: "active",
            limit: 1,
          })
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const finishedSessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions({
      subject_id: effectiveSubjectId ?? 0,
      status: "finished",
      limit: 8,
    }),
    queryFn: () =>
      effectiveSubjectId !== null
        ? listSessions({
            subject_id: effectiveSubjectId,
            status: "finished",
            limit: 8,
          })
        : Promise.resolve([]),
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
      void queryClient.invalidateQueries({
        queryKey: queryKeys.analyticsRoot,
      });
      navigate(`/practice/sessions/${res.session.id}`);
    },
    onSettled: () => {
      startInFlightRef.current = false;
    },
  });

  const skills = skillsQuery.data ?? [];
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

  const validateBeforeStart = (): number | null => {
    if (effectiveSubjectId === null) {
      setValidationError("Vui lòng chọn môn học.");
      return null;
    }
    if (activeTab === "custom" && selectedSkillIds.length === 0) {
      setValidationError("Vui lòng chọn ít nhất 1 chuyên đề.");
      return null;
    }
    if (parsedSize === null) {
      setValidationError(
        `Số câu phải từ ${MIN_QUESTION_COUNT} đến ${MAX_QUESTION_COUNT}.`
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

    if (activeTab === "adaptive") {
      startMutation.mutate({
        subject_id: effectiveSubjectId,
        mode: "adaptive",
        size: validSize,
      });
      return;
    }

    if (activeTab === "diagnostic") {
      startMutation.mutate({
        subject_id: effectiveSubjectId,
        mode: "practice",
        skill_ids: null,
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

  if (isSubjectsPending) {
    return (
      <Card title="Luyện tập">
        <div className="flex items-center gap-2.5 py-6 text-slate-500">
          <Spinner size="sm" className="text-indigo-600" />
          <span className="text-sm">Đang tải...</span>
        </div>
      </Card>
    );
  }

  if (isSubjectsError && subjects.length === 0) {
    return (
      <Card title="Luyện tập">
        <div className="space-y-3">
          <Alert variant="error">
            {extractApiErrorMessage(subjectsError, "Không thể tải môn học.")}
          </Alert>
          <Button
            size="sm"
            onClick={() => void refetchSubjects()}
            isLoading={isSubjectsFetching}
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  const isStartDisabled =
    startMutation.isPending ||
    skillsQuery.isPending ||
    activeSessionsQuery.isPending ||
    skills.length === 0 ||
    effectiveSubjectId === null;

  return (
    <div className="space-y-6">
      {activeSession ? (
        <div className="flex flex-col justify-between gap-3 rounded-2xl border border-amber-200 bg-amber-50/60 p-4 sm:flex-row sm:items-center">
          <div className="space-y-0.5">
            <p className="text-xs font-semibold text-amber-800">
              {`Phiên đang mở · ${SESSION_MODE_LABELS[activeSession.mode]}`}
            </p>
            <p className="text-sm font-bold text-slate-900">
              {`Đã làm ${activeSession.submitted}/${activeSession.total} câu`}
            </p>
          </div>
          <LinkButton to={`/practice/sessions/${activeSession.id}`} size="sm">
            Làm tiếp
          </LinkButton>
        </div>
      ) : null}

      <Card title="Tạo phiên luyện tập">
        <div className="space-y-5">
          {/* Chọn chế độ */}
          <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {(
              [
                {
                  key: "adaptive",
                  title: "Theo lộ trình",
                  desc: "Tự động chọn câu theo mức nắm vững và lịch ôn",
                },
                {
                  key: "diagnostic",
                  title: "Kiểm tra tổng hợp",
                  desc: "Phân bổ câu hỏi đều qua tất cả chuyên đề",
                },
                {
                  key: "custom",
                  title: "Tự chọn chuyên đề",
                  desc: "Chọn một hoặc nhiều chuyên đề cụ thể",
                },
              ] as const
            ).map((modeItem) => {
              const isSelected = activeTab === modeItem.key;
              return (
                <button
                  key={modeItem.key}
                  type="button"
                  onClick={() => {
                    setActiveTab(modeItem.key);
                    resetFormFeedback();
                  }}
                  className={`rounded-xl border p-3.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "border-indigo-600 bg-indigo-50/50"
                      : "border-slate-200 bg-white hover:bg-slate-50"
                  }`}
                >
                  <p className="text-sm font-bold text-slate-900">
                    {modeItem.title}
                  </p>
                  <p className="mt-0.5 text-xs text-slate-500">
                    {modeItem.desc}
                  </p>
                </button>
              );
            })}
          </div>

          {/* Danh sách chuyên đề khi ở tab custom */}
          {activeTab === "custom" ? (
            <div className="space-y-2.5">
              <div className="flex items-center justify-between">
                <span className="text-xs font-semibold text-slate-600">
                  {`Chuyên đề (${selectedSkillIds.length}/${skills.length})`}
                </span>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveSubjectId === null) {
                        return;
                      }
                      resetFormFeedback();
                      setCustomSkillIdsBySubject((prev) => ({
                        ...prev,
                        [effectiveSubjectId]: skills.map((s) => s.id),
                      }));
                    }}
                    className="text-xs font-medium text-indigo-600 hover:underline cursor-pointer"
                  >
                    Chọn tất cả
                  </button>
                  <span className="text-xs text-slate-300">·</span>
                  <button
                    type="button"
                    onClick={() => {
                      if (effectiveSubjectId === null) {
                        return;
                      }
                      resetFormFeedback();
                      setCustomSkillIdsBySubject((prev) => ({
                        ...prev,
                        [effectiveSubjectId]: [],
                      }));
                    }}
                    className="text-xs font-medium text-slate-500 hover:underline cursor-pointer"
                  >
                    Bỏ chọn
                  </button>
                </div>
              </div>

              {skillsQuery.isPending ? (
                <div className="flex items-center gap-2 py-3 text-slate-500">
                  <Spinner size="sm" className="text-indigo-600" />
                  <span className="text-xs">Đang tải chuyên đề...</span>
                </div>
              ) : (
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                  {skills.map((skill) => {
                    const isChecked = selectedSkillIdSet.has(skill.id);
                    return (
                      <label
                        key={skill.id}
                        className={`flex cursor-pointer items-center justify-between gap-2 rounded-lg border px-3 py-2 text-xs transition-colors ${
                          isChecked
                            ? "border-indigo-300 bg-indigo-50/40"
                            : "border-slate-200 bg-white hover:bg-slate-50"
                        }`}
                      >
                        <div className="flex min-w-0 items-center gap-2.5">
                          <input
                            type="checkbox"
                            checked={isChecked}
                            disabled={startMutation.isPending}
                            onChange={() => handleToggleSkill(skill.id)}
                            className="h-3.5 w-3.5 rounded border-slate-300 text-indigo-600"
                          />
                          <span className="truncate font-medium text-slate-800">
                            {skill.name}
                          </span>
                        </div>
                        <span className="shrink-0 font-mono text-[11px] text-slate-400 tabular-nums">
                          {`${skill.question_count} câu`}
                        </span>
                      </label>
                    );
                  })}
                </div>
              )}
            </div>
          ) : null}

          {/* Số lượng câu */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-t border-slate-100 pt-4">
            <div className="flex flex-wrap items-center gap-2">
              <label
                htmlFor={sizeInputId}
                className="mr-1 text-xs font-semibold text-slate-600"
              >
                Số câu:
              </label>
              {QUESTION_COUNT_PRESETS.map((preset) => (
                <Button
                  key={preset}
                  size="sm"
                  variant={parsedSize === preset ? "primary" : "outline"}
                  disabled={startMutation.isPending}
                  onClick={() => {
                    setSizeInput(String(preset));
                    resetFormFeedback();
                  }}
                >
                  {`${preset} câu`}
                </Button>
              ))}
              <input
                id={sizeInputId}
                type="number"
                min={MIN_QUESTION_COUNT}
                max={MAX_QUESTION_COUNT}
                step={1}
                value={sizeInput}
                disabled={startMutation.isPending}
                onChange={(e) => {
                  setSizeInput(e.target.value);
                  resetFormFeedback();
                }}
                aria-label="Số lượng câu hỏi"
                className="w-20 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs tabular-nums text-slate-900 focus:border-indigo-500 focus:outline-none"
              />
            </div>

            <Button
              size="md"
              disabled={isStartDisabled}
              isLoading={startMutation.isPending}
              onClick={handlePrimaryStartClick}
            >
              Bắt đầu làm bài
            </Button>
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

          {confirmReplace && activeSession ? (
            <Alert variant="info" title="Đóng phiên đang làm?">
              <div className="flex items-center justify-between gap-3">
                <span className="text-xs text-slate-600">
                  Phiên đang mở sẽ kết thúc để tạo phiên mới.
                </span>
                <div className="flex shrink-0 gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={startMutation.isPending}
                    isLoading={startMutation.isPending}
                    onClick={() => {
                      const validSize = validateBeforeStart();
                      if (validSize !== null) {
                        executeStartMutation(validSize);
                      }
                    }}
                  >
                    Đồng ý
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
      </Card>

      {/* Lịch sử gần đây */}
      <Card title="Lịch sử gần đây">
        {finishedSessionsQuery.isPending ? (
          <div className="flex items-center gap-2 py-4 text-slate-500">
            <Spinner size="sm" className="text-indigo-600" />
            <span className="text-xs">Đang tải...</span>
          </div>
        ) : finishedSessions.length === 0 ? (
          <p className="py-3 text-sm text-slate-500">
            Chưa có phiên luyện tập nào hoàn thành.
          </p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {finishedSessions.map((session) => {
              const acc =
                session.total > 0
                  ? Math.round((session.correct / session.total) * 100)
                  : 0;
              return (
                <li
                  key={session.id}
                  className="flex items-center justify-between gap-3 py-2.5 first:pt-0 last:pb-0"
                >
                  <div className="flex flex-wrap items-center gap-2.5 text-xs">
                    <span className="rounded bg-slate-100 px-2 py-0.5 font-medium text-slate-700">
                      {SESSION_MODE_LABELS[session.mode]}
                    </span>
                    <span className="font-semibold text-slate-900 tabular-nums">
                      {`${session.correct}/${session.total} đúng (${acc}%)`}
                    </span>
                    <span className="text-slate-400">
                      {formatDateTimeHCM(
                        session.finished_at ?? session.started_at
                      )}
                    </span>
                  </div>
                  <LinkButton
                    to={`/practice/sessions/${session.id}`}
                    variant="outline"
                    size="sm"
                  >
                    Xem lại
                  </LinkButton>
                </li>
              );
            })}
          </ul>
        )}
      </Card>
    </div>
  );
}
