import { useQuery } from "@tanstack/react-query";
import { AlertCircle } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { getAnalytics } from "../api/analytics";
import { extractApiErrorMessage } from "../api/errors";
import { queryKeys } from "../api/queryKeys";
import type {
  DailyActivityOut,
  MasteryStatus,
  MasteryTrajectoryPointOut,
  ReadinessLevel,
  SkillAnalyticsDetailOut,
} from "../api/types";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";
import { toPercentage } from "../lib/format";

const READINESS_LABELS: Record<ReadinessLevel, string> = {
  starting: "Mới bắt đầu",
  building: "Đang tích lũy",
  ready: "Sẵn sàng thi",
  mastered: "Thành thạo",
};

const STATUS_BADGE: Record<
  MasteryStatus,
  { label: string; badgeClass: string; barClass: string }
> = {
  not_started: {
    label: "Chưa học",
    badgeClass: "bg-slate-100 text-slate-600",
    barClass: "bg-slate-300",
  },
  learning: {
    label: "Đang học",
    badgeClass: "bg-indigo-50 text-indigo-700",
    barClass: "bg-indigo-600",
  },
  mastered: {
    label: "Đã đạt",
    badgeClass: "bg-emerald-50 text-emerald-700",
    barClass: "bg-emerald-500",
  },
};

function formatReviewDue(dueIso: string | null): {
  text: string;
  isOverdue: boolean;
} {
  if (!dueIso) {
    return { text: "—", isOverdue: false };
  }
  const diffMs = new Date(dueIso).getTime() - Date.now();
  if (diffMs <= 0) {
    return { text: "Đến hạn ôn", isOverdue: true };
  }
  const days = Math.ceil(diffMs / (1000 * 60 * 60 * 24));
  return { text: `Sau ${days} ngày`, isOverdue: false };
}

function TrajectoryChart({
  points,
}: {
  points: MasteryTrajectoryPointOut[];
}) {
  if (points.length === 0) {
    return (
      <div className="flex h-44 items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/50 text-xs text-slate-400">
        Chưa có dữ liệu lượt trả lời để hiển thị biểu đồ.
      </div>
    );
  }

  const width = 560;
  const height = 160;
  const padX = 28;
  const padY = 18;
  const innerW = width - padX * 2;
  const innerH = height - padY * 2;

  const toX = (i: number) =>
    points.length === 1
      ? padX + innerW / 2
      : padX + (i / (points.length - 1)) * innerW;
  const toY = (val: number) =>
    padY + innerH - Math.max(0, Math.min(1, val)) * innerH;

  const masteryPath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(i).toFixed(1)} ${toY(pt.p_mastery_after).toFixed(1)}`)
    .join(" ");

  const predictedPath = points
    .map((pt, i) => `${i === 0 ? "M" : "L"} ${toX(i).toFixed(1)} ${toY(pt.predicted_correct).toFixed(1)}`)
    .join(" ");

  const thresholdY = toY(0.95);

  return (
    <div className="space-y-2">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-44 w-full overflow-visible"
        role="img"
        aria-label="Biểu đồ tiến bộ năng lực"
      >
        {/* Đường chuẩn 95% */}
        <line
          x1={padX}
          y1={thresholdY}
          x2={width - padX}
          y2={thresholdY}
          stroke="#10b981"
          strokeDasharray="4 4"
          strokeWidth="1"
        />
        <text
          x={width - padX}
          y={thresholdY - 4}
          textAnchor="end"
          className="fill-emerald-600 text-[9px] font-medium"
        >
          Ngưỡng đạt 95%
        </text>

        {/* Lưới ngang 0%, 50% */}
        {[0, 0.5].map((lvl) => (
          <line
            key={lvl}
            x1={padX}
            y1={toY(lvl)}
            x2={width - padX}
            y2={toY(lvl)}
            stroke="#e2e8f0"
            strokeWidth="1"
          />
        ))}

        {/* Đường dự đoán đúng P(Correct) */}
        <path
          d={predictedPath}
          fill="none"
          stroke="#94a3b8"
          strokeWidth="1.5"
          strokeDasharray="3 3"
        />

        {/* Đường năng lực P(L) */}
        <path
          d={masteryPath}
          fill="none"
          stroke="#4f46e5"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {points.map((pt, i) => (
          <circle
            key={pt.attempt_index}
            cx={toX(i)}
            cy={toY(pt.p_mastery_after)}
            r="3"
            className={pt.is_correct ? "fill-indigo-600" : "fill-rose-500"}
          >
            <title>{`Lượt #${pt.attempt_index} (${pt.skill_name}): ${toPercentage(pt.p_mastery_before)}% → ${toPercentage(pt.p_mastery_after)}%`}</title>
          </circle>
        ))}
      </svg>

      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500">
        <div className="flex items-center gap-4">
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-indigo-600" />
            <span>Mức nắm vững P(L)</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-0.5 w-3 bg-slate-400" />
            <span>Dự đoán đúng câu tiếp</span>
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500" />
            <span>Lượt trả lời sai</span>
          </span>
        </div>
        <span className="font-mono tabular-nums">
          {`${points.length} lượt gần nhất`}
        </span>
      </div>
    </div>
  );
}

function WeeklyActivityMini({ days }: { days: DailyActivityOut[] }) {
  const maxAttempts = Math.max(1, ...days.map((d) => d.attempts_count));

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs text-slate-500">
        <span>Hoạt động 7 ngày qua</span>
        <span className="font-mono tabular-nums">
          {`${days.reduce((s, d) => s + d.attempts_count, 0)} câu`}
        </span>
      </div>
      <div className="grid grid-cols-7 gap-1.5 pt-1">
        {days.map((d) => {
          const ratio = d.attempts_count / maxAttempts;
          const heightPct =
            d.attempts_count > 0 ? Math.max(20, Math.round(ratio * 100)) : 8;
          const shortDate = d.date.slice(8, 10) + "/" + d.date.slice(5, 7);
          return (
            <div
              key={d.date}
              className="flex flex-col items-center gap-1"
              title={`${shortDate}: ${d.attempts_count} câu, ${d.lessons_completed} bài học`}
            >
              <div className="flex h-12 w-full items-end rounded bg-slate-100 p-0.5">
                <div
                  className={`w-full rounded-xs ${
                    d.attempts_count > 0 ? "bg-indigo-600" : "bg-slate-200"
                  }`}
                  style={{ height: `${heightPct}%` }}
                />
              </div>
              <span className="font-mono text-[10px] text-slate-400 tabular-nums">
                {shortDate}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function SkillAnalyticsRow({ item }: { item: SkillAnalyticsDetailOut }) {
  const cfg = STATUS_BADGE[item.status];
  const masteryPct = toPercentage(item.p_mastery);
  const predictedPct = toPercentage(item.predicted_correct);
  const review = formatReviewDue(item.review_due_at);
  const avgSec =
    item.avg_time_spent_ms > 0
      ? `${(item.avg_time_spent_ms / 1000).toFixed(1)}s`
      : "—";

  return (
    <tr className="hover:bg-slate-50/70">
      <td className="py-3 pr-4">
        <div className="font-medium text-slate-900">{item.skill_name}</div>
        <div className="mt-0.5 text-[11px] text-slate-400">
          {`Chặng ${item.depth + 1} · Bài giảng: ${
            item.lesson_status === "completed"
              ? "Đã xong"
              : item.lesson_status === "in_progress"
                ? "Đang xem"
                : "Chưa mở"
          }`}
        </div>
      </td>
      <td className="px-3 py-3">
        <span
          className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${cfg.badgeClass}`}
        >
          {cfg.label}
        </span>
      </td>
      <td className="px-3 py-3">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-20 overflow-hidden rounded-full bg-slate-100">
            <div
              className={`h-full rounded-full ${cfg.barClass}`}
              style={{ width: `${masteryPct}%` }}
            />
          </div>
          <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
            {`${masteryPct}%`}
          </span>
        </div>
      </td>
      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
        {`${predictedPct}%`}
      </td>
      <td className="px-3 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
        {`${item.correct_count}/${item.attempts_count} (${avgSec})`}
      </td>
      <td className="px-3 py-3 text-right text-xs">
        <span
          className={
            review.isOverdue
              ? "font-semibold text-indigo-600"
              : "text-slate-500"
          }
        >
          {review.text}
        </span>
      </td>
      <td className="pl-3 py-3 text-right">
        <Link
          to={`/practice?skill=${item.skill_id}`}
          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
        >
          Luyện
        </Link>
      </td>
    </tr>
  );
}

export function Mastery() {
  const { effectiveSubjectId, isPending: isSubjectsPending } = useSubject();
  const [selectedSkillFilter, setSelectedSkillFilter] = useState<
    number | "all"
  >("all");
  const [showModelParams, setShowModelParams] = useState(false);

  const analyticsQuery = useQuery({
    queryKey: queryKeys.analytics(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getAnalytics(effectiveSubjectId)
        : Promise.resolve(null),
    enabled: effectiveSubjectId !== null,
  });

  if (isSubjectsPending || analyticsQuery.isPending) {
    return (
      <Card title="Tiến độ & Phân tích">
        <div className="flex items-center gap-2.5 py-6 text-slate-500">
          <Spinner size="sm" className="text-indigo-600" />
          <span className="text-sm">Đang tải dữ liệu phân tích...</span>
        </div>
      </Card>
    );
  }

  if (analyticsQuery.isError || !analyticsQuery.data) {
    return (
      <Card title="Tiến độ & Phân tích">
        <div className="space-y-3">
          <Alert variant="error">
            {extractApiErrorMessage(
              analyticsQuery.error,
              "Không thể tải dữ liệu năng lực và hành vi."
            )}
          </Alert>
          <Button
            size="sm"
            onClick={() => void analyticsQuery.refetch()}
            isLoading={analyticsQuery.isFetching}
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  const { metrics, segment, alerts, readiness, skills, trajectory } =
    analyticsQuery.data;

  const filteredTrajectory =
    selectedSkillFilter === "all"
      ? trajectory
      : trajectory.filter((pt) => pt.skill_id === selectedSkillFilter);

  const avgResponseSec =
    metrics.avg_time_spent_ms > 0
      ? `${(metrics.avg_time_spent_ms / 1000).toFixed(1)}s`
      : "—";
  const studyMinutes = Math.max(
    0,
    Math.round(metrics.total_study_time_sec / 60)
  );

  return (
    <div className="space-y-6">
      {/* Hàng 1: 4 chỉ số cốt lõi */}
      <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Mức độ sẵn sàng</p>
          <div className="mt-1 flex items-baseline justify-between gap-2">
            <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
              {`${readiness.readiness_score}%`}
            </span>
            <span className="text-xs font-medium text-indigo-600">
              {READINESS_LABELS[readiness.readiness_level]}
            </span>
          </div>
          <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
            {`Dự báo đúng câu tiếp: ${toPercentage(readiness.estimated_accuracy)}%`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Kỹ năng đạt</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {`${readiness.mastered_skills}/${readiness.total_skills}`}
          </p>
          <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
            {`${readiness.learning_skills} đang học · ${readiness.not_started_skills} chưa học`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Tốc độ phản hồi TB</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {avgResponseSec}
          </p>
          <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
            {`Chính xác: ${
              metrics.total_attempts > 0
                ? `${toPercentage(metrics.overall_accuracy)}% (${metrics.total_correct}/${metrics.total_attempts})`
                : "—"
            }`}
          </p>
        </div>

        <div className="rounded-xl border border-slate-200 bg-white p-4">
          <p className="text-xs text-slate-500">Thời gian & Lý thuyết</p>
          <p className="mt-1 font-mono text-2xl font-bold text-slate-900 tabular-nums">
            {`${studyMinutes} phút`}
          </p>
          <p className="mt-2 text-[11px] text-slate-400 tabular-nums">
            {`Hoàn thành ${metrics.lessons_completed_count}/${metrics.total_lessons_count} bài giảng`}
          </p>
        </div>
      </section>

      {/* Hàng 2: Biểu đồ năng lực + Phân tích hành vi */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="lg:col-span-7">
          <Card
            className="h-full"
            title="Biểu đồ tiến bộ năng lực"
            headerAction={
              <select
                value={selectedSkillFilter}
                onChange={(e) =>
                  setSelectedSkillFilter(
                    e.target.value === "all" ? "all" : Number(e.target.value)
                  )
                }
                aria-label="Lọc theo chuyên đề"
                className="rounded-lg border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 focus:border-indigo-500 focus:outline-none"
              >
                <option value="all">Tất cả chuyên đề</option>
                {skills.map((s) => (
                  <option key={s.skill_id} value={s.skill_id}>
                    {s.skill_name}
                  </option>
                ))}
              </select>
            }
          >
            <TrajectoryChart points={filteredTrajectory} />
          </Card>
        </div>

        <div className="lg:col-span-5">
          <Card className="h-full" title="Phân tích hành vi học tập">
            <div className="space-y-4">
              {/* Nhóm phong cách học */}
              <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-500">
                    Phong cách học hiện tại
                  </span>
                  <span className="rounded bg-indigo-50 px-2 py-0.5 text-xs font-bold text-indigo-700">
                    {segment.label}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-slate-700">
                  {segment.summary}
                </p>
                <p className="mt-1 text-xs font-medium text-slate-900">
                  {segment.advice}
                </p>
              </div>

              {/* Các chỉ số hành vi */}
              <dl className="grid grid-cols-2 gap-2.5 text-xs">
                <div className="rounded-lg border border-slate-100 p-2.5">
                  <dt className="text-slate-500">Học lý thuyết trước</dt>
                  <dd className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {`${toPercentage(metrics.theory_first_rate)}%`}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-100 p-2.5">
                  <dt className="text-slate-500">Chọn vội (&lt; 4s, sai)</dt>
                  <dd className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {`${metrics.rapid_guess_count} câu (${toPercentage(metrics.rapid_guess_rate)}%)`}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-100 p-2.5">
                  <dt className="text-slate-500">Bỏ qua câu hỏi</dt>
                  <dd className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {`${metrics.skip_count} câu (${toPercentage(metrics.skip_rate)}%)`}
                  </dd>
                </div>
                <div className="rounded-lg border border-slate-100 p-2.5">
                  <dt className="text-slate-500">Tương tác video</dt>
                  <dd className="mt-0.5 font-mono font-bold text-slate-900 tabular-nums">
                    {`${metrics.video_play_count} phát · ${metrics.video_seek_count} tua`}
                  </dd>
                </div>
              </dl>

              <WeeklyActivityMini days={metrics.daily_activity} />

              {alerts.length > 0 ? (
                <div className="space-y-2 border-t border-slate-100 pt-3">
                  {alerts.slice(0, 2).map((alert) => (
                    <div
                      key={alert.code}
                      className="flex items-start justify-between gap-2 rounded-lg bg-amber-50/70 px-3 py-2 text-xs"
                    >
                      <div className="flex items-start gap-2">
                        <AlertCircle
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600"
                          aria-hidden="true"
                        />
                        <div>
                          <span className="font-semibold text-slate-900">
                            {`${alert.title}: `}
                          </span>
                          <span className="text-slate-600">
                            {alert.message}
                          </span>
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </Card>
        </div>
      </div>

      {/* Hàng 3: Bảng chi tiết kỹ năng & Lịch ôn tập */}
      <Card
        title="Chi tiết kỹ năng & Lịch ôn tập"
        headerAction={
          <button
            type="button"
            onClick={() => setShowModelParams((prev) => !prev)}
            className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
          >
            {showModelParams ? "Ẩn tham số BKT" : "Xem tham số BKT"}
          </button>
        }
      >
        <div className="space-y-4">
          {showModelParams ? (
            <div className="rounded-xl border border-slate-200 bg-slate-50 p-3.5 text-xs text-slate-600">
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <div>
                  <span className="font-semibold text-slate-800">P(L₀):</span>{" "}
                  Xác suất biết ban đầu
                </div>
                <div>
                  <span className="font-semibold text-slate-800">P(T):</span>{" "}
                  Xác suất học được sau mỗi câu
                </div>
                <div>
                  <span className="font-semibold text-slate-800">P(G):</span>{" "}
                  Xác suất đoán trúng
                </div>
                <div>
                  <span className="font-semibold text-slate-800">P(S):</span>{" "}
                  Xác suất sơ suất làm sai
                </div>
              </div>
            </div>
          ) : null}

          <div className="overflow-x-auto">
            <table className="min-w-full divide-y divide-slate-200 text-left text-sm">
              <thead>
                <tr className="text-xs font-semibold uppercase tracking-wider text-slate-400">
                  <th scope="col" className="pb-2.5 pr-4">
                    Chuyên đề
                  </th>
                  <th scope="col" className="px-3 pb-2.5">
                    Trạng thái
                  </th>
                  <th scope="col" className="px-3 pb-2.5">
                    Mức nắm vững
                  </th>
                  <th scope="col" className="px-3 pb-2.5 text-right">
                    Dự đoán đúng
                  </th>
                  <th scope="col" className="px-3 pb-2.5 text-right">
                    Lượt làm (Tốc độ)
                  </th>
                  <th scope="col" className="px-3 pb-2.5 text-right">
                    Lịch ôn
                  </th>
                  {showModelParams ? (
                    <th scope="col" className="px-3 pb-2.5 text-right">
                      P(L₀)/P(T)/P(G)/P(S)
                    </th>
                  ) : null}
                  <th scope="col" className="pl-3 pb-2.5 text-right">
                    Thao tác
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {skills.map((item) => {
                  if (!showModelParams) {
                    return <SkillAnalyticsRow key={item.skill_id} item={item} />;
                  }
                  const cfg = STATUS_BADGE[item.status];
                  const masteryPct = toPercentage(item.p_mastery);
                  const predictedPct = toPercentage(item.predicted_correct);
                  const review = formatReviewDue(item.review_due_at);
                  const avgSec =
                    item.avg_time_spent_ms > 0
                      ? `${(item.avg_time_spent_ms / 1000).toFixed(1)}s`
                      : "—";

                  return (
                    <tr key={item.skill_id} className="hover:bg-slate-50/70">
                      <td className="py-3 pr-4">
                        <div className="font-medium text-slate-900">
                          {item.skill_name}
                        </div>
                        <div className="mt-0.5 text-[11px] text-slate-400">
                          {`Chặng ${item.depth + 1}`}
                        </div>
                      </td>
                      <td className="px-3 py-3">
                        <span
                          className={`inline-flex rounded px-2 py-0.5 text-xs font-medium ${cfg.badgeClass}`}
                        >
                          {cfg.label}
                        </span>
                      </td>
                      <td className="px-3 py-3">
                        <span className="font-mono text-xs font-semibold text-slate-900 tabular-nums">
                          {`${masteryPct}%`}
                        </span>
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-700 tabular-nums">
                        {`${predictedPct}%`}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-xs text-slate-600 tabular-nums">
                        {`${item.correct_count}/${item.attempts_count} (${avgSec})`}
                      </td>
                      <td className="px-3 py-3 text-right text-xs">
                        {review.text}
                      </td>
                      <td className="px-3 py-3 text-right font-mono text-[11px] text-slate-500 tabular-nums">
                        {`${item.p_init}/${item.p_learn}/${item.p_guess}/${item.p_slip}`}
                      </td>
                      <td className="pl-3 py-3 text-right">
                        <Link
                          to={`/practice?skill=${item.skill_id}`}
                          className="rounded-md border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          Luyện
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </Card>
    </div>
  );
}
