import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { getSubjects } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type { MasteryStatus, SkillMasteryOut } from "../api/types";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";
import { toPercentage } from "../lib/format";

interface StatusVisualConfig {
  label: string;
  badgeClass: string;
  barClass: string;
}

const STATUS_CONFIG: Record<MasteryStatus, StatusVisualConfig> = {
  not_started: {
    label: "Chưa học",
    badgeClass: "bg-slate-100 text-slate-700",
    barClass: "bg-slate-400",
  },
  learning: {
    label: "Đang học",
    badgeClass: "bg-amber-50 text-amber-700",
    barClass: "bg-indigo-600",
  },
  mastered: {
    label: "Thành thạo",
    badgeClass: "bg-emerald-50 text-emerald-700",
    barClass: "bg-emerald-600",
  },
};

function SkillMasteryCard({ item }: { item: SkillMasteryOut }) {
  const statusConfig = STATUS_CONFIG[item.status];
  const masteryPercent = toPercentage(item.p_mastery);
  const predictedPercent = toPercentage(item.predicted_correct);

  return (
    <Card className="h-full">
      <div className="flex h-full flex-col justify-between gap-4">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <h3 className="min-w-0 flex-1 break-words text-base font-semibold text-slate-900">
            {item.skill_name}
          </h3>
          <span
            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-medium ${statusConfig.badgeClass}`}
          >
            {statusConfig.label}
          </span>
        </div>

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-sm">
            <span className="text-slate-600">Mức độ thành thạo</span>
            <span className="font-semibold tabular-nums text-slate-900">
              {`${masteryPercent}%`}
            </span>
          </div>
          <div
            className="h-2.5 w-full overflow-hidden rounded-full bg-slate-100"
            role="progressbar"
            aria-valuenow={masteryPercent}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-label={`Mức độ thành thạo ${item.skill_name}`}
          >
            <div
              className={`h-full rounded-full transition-all duration-300 ${statusConfig.barClass}`}
              style={{ width: `${masteryPercent}%` }}
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 border-t border-slate-100 pt-3">
          <p className="text-xs text-slate-600">
            {`Dự đoán làm đúng câu tiếp: ${predictedPercent}%`}
          </p>
          <p className="text-xs font-medium tabular-nums text-slate-500">
            {`${item.attempts_count} lượt làm`}
          </p>
        </div>
      </div>
    </Card>
  );
}

export function Mastery() {
  const [selectedSubjectId, setSelectedSubjectId] = useState<number | null>(
    null
  );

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

  if (subjectsQuery.isPending) {
    return (
      <Card title="Năng lực theo kỹ năng">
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
      <Card title="Năng lực theo kỹ năng">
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
        title="Năng lực theo kỹ năng"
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
          Chưa có môn học nào để hiển thị dữ liệu năng lực.
        </Alert>
      </Card>
    );
  }

  const masteryItems = masteryQuery.data ?? [];
  const masteredCount = masteryItems.filter(
    (item) => item.status === "mastered"
  ).length;
  const learningCount = masteryItems.filter(
    (item) => item.status === "learning"
  ).length;
  const notStartedCount = masteryItems.filter(
    (item) => item.status === "not_started"
  ).length;

  return (
    <div className="space-y-6">
      <Card
        title="Năng lực theo kỹ năng"
        description={
          selectedSubject
            ? `Môn học: ${selectedSubject.name}`
            : "Theo dõi mức độ thành thạo từng kỹ năng."
        }
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={masteryQuery.isFetching || subjectsQuery.isFetching}
            loadingText="Đang làm mới..."
            onClick={() => {
              if (subjectsQuery.isError) {
                void subjectsQuery.refetch();
              }
              if (effectiveSubjectId !== null) {
                void masteryQuery.refetch();
              }
            }}
          >
            Làm mới
          </Button>
        }
      >
        <div className="space-y-4">
          {subjects.length > 1 ? (
            <div className="space-y-2">
              <p className="text-xs font-semibold uppercase tracking-wider text-slate-400">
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
                      onClick={() => setSelectedSubjectId(subject.id)}
                    >
                      {subject.name}
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}

          {masteryQuery.isPending ? (
            <div className="flex items-center gap-3 py-4 text-slate-600">
              <Spinner size="md" className="text-indigo-600" />
              <span className="text-sm font-medium">
                Đang tải dữ liệu năng lực...
              </span>
            </div>
          ) : null}

          {masteryQuery.isError && !masteryQuery.data ? (
            <div className="space-y-4">
              <Alert variant="error" title="Không thể tải dữ liệu năng lực">
                {extractApiErrorMessage(
                  masteryQuery.error,
                  "Đã xảy ra lỗi khi tải mức độ thành thạo. Vui lòng thử lại."
                )}
              </Alert>
              <Button
                onClick={() => void masteryQuery.refetch()}
                isLoading={masteryQuery.isFetching}
                loadingText="Đang thử lại..."
              >
                Thử lại
              </Button>
            </div>
          ) : null}

          {masteryQuery.data && masteryItems.length === 0 ? (
            <Alert variant="info">
              Môn học này hiện chưa có kỹ năng nào được thiết lập.
            </Alert>
          ) : null}

          {masteryQuery.data && masteryItems.length > 0 ? (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3">
                <p className="text-xs font-medium text-emerald-700">
                  Thành thạo
                </p>
                <p className="mt-1 text-xl font-bold tabular-nums text-emerald-900">
                  {masteredCount}
                </p>
              </div>
              <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3">
                <p className="text-xs font-medium text-amber-700">Đang học</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-amber-900">
                  {learningCount}
                </p>
              </div>
              <div className="rounded-xl border border-slate-200 bg-slate-50 px-4 py-3">
                <p className="text-xs font-medium text-slate-600">Chưa học</p>
                <p className="mt-1 text-xl font-bold tabular-nums text-slate-900">
                  {notStartedCount}
                </p>
              </div>
            </div>
          ) : null}
        </div>
      </Card>

      {masteryQuery.isError && masteryQuery.data ? (
        <Alert
          variant="error"
          title="Không thể làm mới dữ liệu năng lực"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void masteryQuery.refetch()}
              isLoading={masteryQuery.isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            masteryQuery.error,
            "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      {masteryItems.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {masteryItems.map((item) => (
            <SkillMasteryCard key={item.skill_id} item={item} />
          ))}
        </div>
      ) : null}
    </div>
  );
}
