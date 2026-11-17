import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useId, useRef, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { getSkills, getSubjects } from "../api/content";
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
import { formatDateTimeHCM } from "../lib/format";

const QUESTION_COUNT_PRESETS = [5, 10, 20] as const;
const DEFAULT_QUESTION_COUNT = 10;
const MIN_QUESTION_COUNT = 1;
const MAX_QUESTION_COUNT = 100;

const SESSION_MODE_BADGES: Record<
  PracticeMode,
  { label: string; badgeClass: string }
> = {
  adaptive: {
    label: "Luyện thông minh",
    badgeClass: "bg-indigo-50 text-indigo-700",
  },
  practice: {
    label: "Theo kỹ năng",
    badgeClass: "bg-slate-100 text-slate-700",
  },
  mock: {
    label: "Thi thử",
    badgeClass: "bg-amber-50 text-amber-800",
  },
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

  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    null
  );
  const [customSkillIdsBySubject, setCustomSkillIdsBySubject] = useState<
    Record<number, number[]>
  >({});
  const [sizeInput, setSizeInput] = useState<string>(
    String(DEFAULT_QUESTION_COUNT)
  );
  const [confirmReplace, setConfirmReplace] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });

  const subjects = subjectsQuery.data ?? [];
  const selectedSubject =
    subjects.find((subject) => subject.id === selectedSubjectId) ??
    subjects[0] ??
    null;
  const effectiveSubjectId = selectedSubject ? selectedSubject.id : null;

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
    if (selectedSkillIds.length === 0) {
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
    startMutation.mutate({
      subject_id: effectiveSubjectId,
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

  if (subjectsQuery.isPending) {
    return (
      <Card title="Thiết lập phiên luyện tập">
        <div className="flex items-center gap-3 py-6 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải danh sách môn học...
          </span>
        </div>
      </Card>
    );
  }

  if (subjectsQuery.isError && !subjectsQuery.data) {
    return (
      <Card title="Thiết lập phiên luyện tập">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải danh sách môn học">
            {extractApiErrorMessage(
              subjectsQuery.error,
              "Đã xảy ra lỗi khi tải danh sách môn học. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={() => void subjectsQuery.refetch()}
            isLoading={subjectsQuery.isFetching}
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
            isLoading={subjectsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={() => void subjectsQuery.refetch()}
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

      {activeSession ? (
        <Card>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div className="min-w-0 flex-1 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-indigo-700">
                  Phiên đang thực hiện
                </span>
                <span
                  className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${SESSION_MODE_BADGES[activeSession.mode].badgeClass}`}
                >
                  {SESSION_MODE_BADGES[activeSession.mode].label}
                </span>
              </div>
              <p className="text-base font-semibold text-slate-900">
                {`Làm tiếp, đã làm ${activeSession.submitted}/${activeSession.total} câu`}
              </p>
            </div>
            <LinkButton
              to={`/practice/sessions/${activeSession.id}`}
              className="shrink-0"
            >
              {`Làm tiếp ${activeSession.submitted}/${activeSession.total}`}
            </LinkButton>
          </div>
        </Card>
      ) : null}

      <Card
        title="Luyện tập theo kỹ năng"
        description={
          selectedSubject
            ? `Môn học: ${selectedSubject.name}`
            : "Chọn kỹ năng và số câu hỏi để bắt đầu phiên luyện tập."
        }
      >
        <div className="space-y-6">
          {subjects.length > 1 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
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

          <div className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-sm font-semibold text-slate-900">
                  Kỹ năng luyện tập
                </p>
                {skillsQuery.data && skills.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    {`Đã chọn ${selectedSkillIds.length}/${skills.length} kỹ năng`}
                  </p>
                ) : null}
              </div>

              {skills.length > 0 ? (
                <div className="flex flex-wrap gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      startMutation.isPending ||
                      selectedSkillIds.length === skills.length
                    }
                    onClick={handleSelectAllSkills}
                  >
                    Chọn tất cả
                  </Button>
                  <Button
                    size="sm"
                    variant="outline"
                    disabled={
                      startMutation.isPending || selectedSkillIds.length === 0
                    }
                    onClick={handleDeselectAllSkills}
                  >
                    Bỏ chọn tất cả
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
                <Alert variant="error" title="Không thể tải danh sách kỹ năng">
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
                  return (
                    <label
                      key={skill.id}
                      className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 transition-colors ${
                        isChecked
                          ? "border-indigo-300 bg-indigo-50/50"
                          : "border-slate-200 bg-white hover:bg-slate-50"
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={isChecked}
                        disabled={startMutation.isPending}
                        onChange={() => handleToggleSkill(skill.id)}
                        className="mt-0.5 h-4 w-4 shrink-0 rounded border-slate-300 text-indigo-600 focus:ring-indigo-500"
                      />
                      <span className="min-w-0 flex-1 break-words text-sm font-medium text-slate-800">
                        {skill.name}
                      </span>
                      <span className="shrink-0 rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium tabular-nums text-slate-600">
                        {`${skill.question_count} câu`}
                      </span>
                    </label>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-2.5">
            <label
              htmlFor={sizeInputId}
              className="block text-sm font-semibold text-slate-900"
            >
              Số lượng câu hỏi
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
              <div className="flex items-center gap-2">
                <input
                  id={sizeInputId}
                  type="number"
                  min={MIN_QUESTION_COUNT}
                  max={MAX_QUESTION_COUNT}
                  step={1}
                  value={sizeInput}
                  disabled={startMutation.isPending}
                  onChange={(event) => handleSizeInputChange(event.target.value)}
                  aria-label="Số lượng câu hỏi tùy chỉnh"
                  className="w-24 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm tabular-nums text-slate-900 transition-colors focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 disabled:cursor-not-allowed disabled:bg-slate-50"
                />
                <span className="text-xs text-slate-500">câu (1–100)</span>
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

          <div className="space-y-3 pt-1">
            <Button
              fullWidth
              size="lg"
              disabled={isStartDisabled}
              isLoading={startMutation.isPending}
              loadingText="Đang tạo phiên luyện tập..."
              onClick={handlePrimaryStartClick}
            >
              Bắt đầu luyện tập
            </Button>

            {confirmReplace && activeSession ? (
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

      <Card
        title="Phiên đã hoàn thành gần đây"
        description="10 phiên luyện tập gần nhất của môn học này."
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={finishedSessionsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={() => void finishedSessionsQuery.refetch()}
          >
            Làm mới
          </Button>
        }
      >
        {finishedSessionsQuery.isPending ? (
          <div className="flex items-center gap-3 py-4 text-slate-600">
            <Spinner size="md" className="text-indigo-600" />
            <span className="text-sm font-medium">
              Đang tải lịch sử phiên luyện tập...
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
          <div className="space-y-4">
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
                return (
                  <li
                    key={session.id}
                    className="flex flex-col gap-3 py-3.5 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                  >
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="text-sm font-medium text-slate-900">
                          {formatDateTimeHCM(
                            session.finished_at ?? session.started_at
                          )}
                        </p>
                        <span
                          className={`inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${modeBadge.badgeClass}`}
                        >
                          {modeBadge.label}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
                        <span className="font-semibold text-emerald-700 tabular-nums">
                          {`${session.correct}/${session.total} đúng`}
                        </span>
                        <span className="tabular-nums">
                          {`Đã nộp ${session.submitted}/${session.total}`}
                        </span>
                      </div>
                    </div>
                    <LinkButton
                      to={`/practice/sessions/${session.id}`}
                      variant="outline"
                      size="sm"
                      className="shrink-0"
                    >
                      Xem kết quả
                    </LinkButton>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </Card>
    </div>
  );
}
