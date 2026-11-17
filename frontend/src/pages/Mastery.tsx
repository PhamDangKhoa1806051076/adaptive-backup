import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpDown,
  Award,
  BarChart3,
  BookOpen,
  BrainCircuit,
  CheckCircle2,
  Circle,
  Clock,
  RefreshCw,
  Search,
  Sparkles,
  Target,
  TrendingUp,
} from "lucide-react";
import { useState } from "react";
import { extractApiErrorMessage } from "../api/errors";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type { MasteryStatus, SkillMasteryOut } from "../api/types";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";
import { toPercentage } from "../lib/format";

type MasteryFilter = "all" | MasteryStatus;
type MasterySort = "default" | "mastery_asc" | "mastery_desc" | "attempts_desc";

interface StatusVisualConfig {
  label: string;
  badgeClass: string;
  barClass: string;
  Icon: typeof CheckCircle2;
}

const STATUS_CONFIG: Record<MasteryStatus, StatusVisualConfig> = {
  not_started: {
    label: "Chưa học",
    badgeClass:
      "bg-slate-100 text-slate-700 ring-1 ring-inset ring-slate-200/80",
    barClass: "bg-slate-400",
    Icon: Circle,
  },
  learning: {
    label: "Đang học",
    badgeClass:
      "bg-amber-50 text-amber-700 ring-1 ring-inset ring-amber-500/20",
    barClass: "bg-gradient-to-r from-indigo-600 to-violet-600",
    Icon: Clock,
  },
  mastered: {
    label: "Thành thạo",
    badgeClass:
      "bg-emerald-50 text-emerald-700 ring-1 ring-inset ring-emerald-500/20",
    barClass: "bg-gradient-to-r from-emerald-500 to-teal-500",
    Icon: CheckCircle2,
  },
};

function MasteryDonutChart({
  avgMasteryPct,
  masteredCount,
  learningCount,
  notStartedCount,
}: {
  avgMasteryPct: number;
  masteredCount: number;
  learningCount: number;
  notStartedCount: number;
}) {
  const total = masteredCount + learningCount + notStartedCount;
  const radius = 46;
  const circumference = 2 * Math.PI * radius;

  const masteredLen = total > 0 ? (masteredCount / total) * circumference : 0;
  const learningLen = total > 0 ? (learningCount / total) * circumference : 0;

  return (
    <div className="relative flex h-32 w-32 shrink-0 items-center justify-center">
      <svg
        className="h-32 w-32 -rotate-90"
        viewBox="0 0 112 112"
        aria-hidden="true"
      >
        {/* Background track (Not started) */}
        <circle
          cx="56"
          cy="56"
          r={radius}
          fill="transparent"
          stroke="#e2e8f0"
          strokeWidth="12"
        />
        {/* Learning segment */}
        {learningLen > 0 ? (
          <circle
            cx="56"
            cy="56"
            r={radius}
            fill="transparent"
            stroke="#4f46e5"
            strokeWidth="12"
            strokeDasharray={`${learningLen} ${circumference}`}
            strokeDashoffset={-masteredLen}
            className="transition-all duration-500"
          />
        ) : null}
        {/* Mastered segment */}
        {masteredLen > 0 ? (
          <circle
            cx="56"
            cy="56"
            r={radius}
            fill="transparent"
            stroke="#10b981"
            strokeWidth="12"
            strokeDasharray={`${masteredLen} ${circumference}`}
            strokeDashoffset={0}
            className="transition-all duration-500"
          />
        ) : null}
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-2xl font-extrabold text-slate-900 tabular-nums">
          {`${avgMasteryPct}%`}
        </span>
        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          TB Môn học
        </span>
      </div>
    </div>
  );
}

function SkillMasteryCard({ item }: { item: SkillMasteryOut }) {
  const statusConfig = STATUS_CONFIG[item.status];
  const StatusIcon = statusConfig.Icon;
  const masteryPercent = toPercentage(item.p_mastery);
  const predictedPercent = toPercentage(item.predicted_correct);

  return (
    <Card className="h-full transition-all hover:border-indigo-200 hover:shadow-md">
      <div className="flex h-full flex-col justify-between gap-4">
        <div className="space-y-3">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <h3 className="min-w-0 flex-1 break-words text-base font-extrabold tracking-tight text-slate-900">
              {item.skill_name}
            </h3>
            <span
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusConfig.badgeClass}`}
            >
              <StatusIcon className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{statusConfig.label}</span>
            </span>
          </div>

          {/* Primary BKT Mastery Progress */}
          <div className="space-y-1.5 rounded-xl border border-slate-100 bg-slate-50/70 p-3">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-semibold text-slate-600">
                Xác suất thành thạo P(Mastery)
              </span>
              <span className="font-mono text-sm font-extrabold tabular-nums text-slate-900">
                {`${masteryPercent}%`}
              </span>
            </div>
            <div
              className="h-2.5 w-full overflow-hidden rounded-full bg-slate-200/80"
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

            {/* Predicted next answer probability */}
            <div className="flex items-center justify-between gap-2 pt-1.5 text-xs">
              <span className="text-slate-500">
                Dự đoán làm đúng câu tiếp:
              </span>
              <span className="font-mono font-bold text-indigo-700 tabular-nums">
                {`${predictedPercent}%`}
              </span>
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-3">
          <span className="inline-flex items-center rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-semibold tabular-nums text-slate-600">
            {`${item.attempts_count} lượt trả lời`}
          </span>

          <div className="flex items-center gap-2">
            <LinkButton
              to="/courses"
              variant="ghost"
              size="sm"
              className="px-2.5 py-1 text-xs"
            >
              <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Lý thuyết</span>
            </LinkButton>
            <LinkButton
              to={`/practice?skill=${item.skill_id}`}
              variant={item.status === "mastered" ? "outline" : "primary"}
              size="sm"
              className="px-3 py-1 text-xs"
            >
              <Target className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Luyện ngay</span>
            </LinkButton>
          </div>
        </div>
      </div>
    </Card>
  );
}

export function Mastery() {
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

  const [statusFilter, setStatusFilter] = useState<MasteryFilter>("all");
  const [sortBy, setSortBy] = useState<MasterySort>("default");
  const [searchQuery, setSearchQuery] = useState("");
  const [showComparisonChart, setShowComparisonChart] = useState(true);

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

  if (isSubjectsPending) {
    return (
      <Card title="Phân tích Năng lực BKT">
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
      <Card title="Phân tích Năng lực BKT">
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
        title="Phân tích Năng lực BKT"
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

  const avgMasteryPct =
    masteryItems.length > 0
      ? toPercentage(
          masteryItems.reduce((sum, item) => sum + item.p_mastery, 0) /
            masteryItems.length
        )
      : 0;
  const avgPredictedPct =
    masteryItems.length > 0
      ? toPercentage(
          masteryItems.reduce((sum, item) => sum + item.predicted_correct, 0) /
            masteryItems.length
        )
      : 0;
  const totalAttempts = masteryItems.reduce(
    (sum, item) => sum + item.attempts_count,
    0
  );

  const normalizedQuery = searchQuery.trim().toLowerCase();
  const filteredAndSortedItems = [...masteryItems]
    .filter((item) => {
      if (statusFilter !== "all" && item.status !== statusFilter) {
        return false;
      }
      if (
        normalizedQuery.length > 0 &&
        !item.skill_name.toLowerCase().includes(normalizedQuery)
      ) {
        return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (sortBy === "mastery_asc") {
        return a.p_mastery - b.p_mastery;
      }
      if (sortBy === "mastery_desc") {
        return b.p_mastery - a.p_mastery;
      }
      if (sortBy === "attempts_desc") {
        return b.attempts_count - a.attempts_count;
      }
      return 0;
    });

  return (
    <div className="space-y-6">
      <Card
        icon={<BrainCircuit className="h-5 w-5" aria-hidden="true" />}
        title="Trung tâm Phân tích Năng lực (Bayesian Knowledge Tracing)"
        description={
          selectedSubject
            ? `Môn học: ${selectedSubject.name}`
            : "Theo dõi xác suất làm chủ kiến thức và dự báo kết quả câu tiếp theo."
        }
        headerAction={
          <div className="flex flex-wrap items-center gap-2">
            <LinkButton to="/practice" size="sm">
              <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Luyện tập nâng điểm</span>
            </LinkButton>
            <Button
              variant="outline"
              size="sm"
              isLoading={masteryQuery.isFetching || isSubjectsFetching}
              loadingText="Đang làm mới..."
              onClick={() => {
                if (isSubjectsError) {
                  void refetchSubjects();
                }
                if (effectiveSubjectId !== null) {
                  void masteryQuery.refetch();
                }
              }}
            >
              <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Làm mới</span>
            </Button>
          </div>
        }
      >
        <div className="space-y-5">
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
            <div className="flex items-center gap-3 py-6 text-slate-600">
              <Spinner size="md" className="text-indigo-600" />
              <span className="text-sm font-medium">
                Đang tải dữ liệu năng lực BKT...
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
            <div className="flex flex-col items-center gap-6 rounded-2xl border border-slate-200/80 bg-gradient-to-br from-indigo-50/40 via-white to-slate-50/70 p-5 md:flex-row">
              <MasteryDonutChart
                avgMasteryPct={avgMasteryPct}
                masteredCount={masteredCount}
                learningCount={learningCount}
                notStartedCount={notStartedCount}
              />

              <div className="grid flex-1 grid-cols-1 gap-3 w-full sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-xl border border-emerald-100 bg-emerald-50/70 px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-emerald-700">
                      Thành thạo
                    </p>
                    <Award
                      className="h-4 w-4 text-emerald-600"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-emerald-950">
                    {masteredCount}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-emerald-700/80">
                    {`Trên tổng ${masteryItems.length} kỹ năng`}
                  </p>
                </div>

                <div className="rounded-xl border border-amber-100 bg-amber-50/70 px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-amber-700">
                      Đang học
                    </p>
                    <Clock
                      className="h-4 w-4 text-amber-600"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-amber-950">
                    {learningCount}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-amber-700/80">
                    Đang tích lũy điểm BKT
                  </p>
                </div>

                <div className="rounded-xl border border-slate-200 bg-white px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-slate-500">
                      Chưa học
                    </p>
                    <Circle
                      className="h-4 w-4 text-slate-400"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-slate-900">
                    {notStartedCount}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-slate-500">
                    Chưa có lượt trả lời
                  </p>
                </div>

                <div className="rounded-xl border border-indigo-100 bg-indigo-50/70 px-4 py-3.5">
                  <div className="flex items-center justify-between">
                    <p className="text-xs font-bold uppercase tracking-wider text-indigo-700">
                      Dự báo đúng TB
                    </p>
                    <TrendingUp
                      className="h-4 w-4 text-indigo-600"
                      aria-hidden="true"
                    />
                  </div>
                  <p className="mt-1.5 font-mono text-2xl font-extrabold tabular-nums text-indigo-950">
                    {`${avgPredictedPct}%`}
                  </p>
                  <p className="mt-0.5 text-[11px] font-medium text-indigo-700/80 tabular-nums">
                    {`Qua ${totalAttempts} lượt làm bài`}
                  </p>
                </div>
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

      {/* Visual BKT Comparison Chart */}
      {masteryItems.length > 0 ? (
        <Card
          icon={<BarChart3 className="h-5 w-5" aria-hidden="true" />}
          title="Biểu đồ tương quan P(Mastery) & Dự báo câu tiếp theo"
          description="So sánh trực quan xác suất thành thạo và xác suất trả lời đúng câu hỏi kế tiếp theo mô hình BKT"
          headerAction={
            <Button
              variant="outline"
              size="sm"
              onClick={() => setShowComparisonChart((prev) => !prev)}
            >
              {showComparisonChart ? "Thu gọn biểu đồ" : "Hiện biểu đồ"}
            </Button>
          }
        >
          {showComparisonChart ? (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center gap-4 text-xs font-semibold text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-sm bg-indigo-600" />
                  <span>Xác suất thành thạo P(Mastery)</span>
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-3 w-3 rounded-sm bg-teal-400" />
                  <span>Dự đoán làm đúng câu tiếp (Predicted Correct)</span>
                </span>
              </div>

              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {masteryItems.map((item) => {
                  const mPct = toPercentage(item.p_mastery);
                  const pPct = toPercentage(item.predicted_correct);
                  return (
                    <div
                      key={item.skill_id}
                      className="rounded-xl border border-slate-100 bg-slate-50/60 p-3.5"
                    >
                      <div className="mb-2 flex items-center justify-between gap-2">
                        <span className="truncate text-xs font-bold text-slate-800 sm:text-sm">
                          {item.skill_name}
                        </span>
                        <span className="shrink-0 font-mono text-xs font-bold text-slate-600 tabular-nums">
                          {`${mPct}% / ${pPct}%`}
                        </span>
                      </div>
                      <div className="space-y-1.5">
                        <div className="h-2 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className="h-full rounded-full bg-indigo-600 transition-all duration-300"
                            style={{ width: `${mPct}%` }}
                          />
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-200/80">
                          <div
                            className="h-full rounded-full bg-teal-400 transition-all duration-300"
                            style={{ width: `${pPct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <p className="text-xs text-slate-500">
              Biểu đồ đang được thu gọn. Nhấn &ldquo;Hiện biểu đồ&rdquo; để xem
              tương quan chi tiết.
            </p>
          )}
        </Card>
      ) : null}

      {/* Filter & Sort Toolbar + Skill Cards Grid */}
      {masteryItems.length > 0 ? (
        <div className="space-y-4">
          <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-2xs lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-wrap items-center gap-1.5">
              {(
                [
                  { key: "all", label: `Tất cả (${masteryItems.length})` },
                  { key: "learning", label: `Đang học (${learningCount})` },
                  { key: "mastered", label: `Thành thạo (${masteredCount})` },
                  { key: "not_started", label: `Chưa học (${notStartedCount})` },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => setStatusFilter(tab.key)}
                  className={`rounded-xl px-3 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                    statusFilter === tab.key
                      ? "bg-indigo-600 text-white shadow-2xs"
                      : "bg-slate-100 text-slate-600 hover:bg-slate-200/80"
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
              <div className="relative flex-1 sm:w-60">
                <Search
                  className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400"
                  aria-hidden="true"
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm tên kỹ năng..."
                  aria-label="Tìm tên kỹ năng"
                  className="w-full rounded-xl border border-slate-200 bg-slate-50/70 py-1.5 pl-9 pr-3 text-xs font-medium text-slate-900 placeholder:text-slate-400 focus:border-indigo-500 focus:bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                />
              </div>

              <div className="flex items-center gap-2">
                <ArrowUpDown
                  className="h-4 w-4 shrink-0 text-slate-400"
                  aria-hidden="true"
                />
                <select
                  value={sortBy}
                  onChange={(e) => setSortBy(e.target.value as MasterySort)}
                  aria-label="Sắp xếp kỹ năng"
                  className="rounded-xl border border-slate-200 bg-white px-3 py-1.5 text-xs font-bold text-slate-700 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-500/20"
                >
                  <option value="default">Thứ tự mặc định</option>
                  <option value="mastery_asc">
                    Năng lực: Thấp → Cao (Ưu tiên)
                  </option>
                  <option value="mastery_desc">Năng lực: Cao → Thấp</option>
                  <option value="attempts_desc">Số lượt làm nhiều nhất</option>
                </select>
              </div>
            </div>
          </div>

          {filteredAndSortedItems.length === 0 ? (
            <Card>
              <p className="py-6 text-center text-sm text-slate-500">
                Không tìm thấy kỹ năng nào phù hợp với bộ lọc hiện tại.
              </p>
            </Card>
          ) : (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
              {filteredAndSortedItems.map((item) => (
                <SkillMasteryCard key={item.skill_id} item={item} />
              ))}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
