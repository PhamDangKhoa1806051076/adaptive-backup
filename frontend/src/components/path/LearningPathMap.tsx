import { CheckCircle2, Clock, Lock } from "lucide-react";
import { Link } from "react-router-dom";
import type {
  SkillAnalyticsDetailOut,
  SkillLessonsOut,
  SkillMasteryOut,
} from "../../api/types";
import { toPercentage } from "../../lib/format";

interface LearningPathMapProps {
  skillGroups: SkillLessonsOut[];
  masteryBySkillId: Map<number, SkillMasteryOut>;
  analyticsSkillById: Map<number, SkillAnalyticsDetailOut>;
}

const STAGE_NAMES: Record<number, string> = {
  0: "Chặng 1 · Nền tảng",
  1: "Chặng 2 · Cấu trúc câu",
  2: "Chặng 3 · Đoạn văn tổng hợp",
};

function computeDepths(groups: SkillLessonsOut[]): Map<number, number> {
  const byId = new Map(groups.map((g) => [g.skill.id, g]));
  const depths = new Map<number, number>();
  const visiting = new Set<number>();

  const getDepth = (skillId: number): number => {
    const cached = depths.get(skillId);
    if (cached !== undefined) {
      return cached;
    }
    if (visiting.has(skillId)) {
      return 0;
    }
    visiting.add(skillId);
    const group = byId.get(skillId);
    const prereqs = (group?.prerequisite_skill_ids ?? []).filter((pid) =>
      byId.has(pid)
    );
    const depth =
      prereqs.length === 0
        ? 0
        : 1 + Math.max(...prereqs.map((pid) => getDepth(pid)));
    visiting.delete(skillId);
    depths.set(skillId, depth);
    return depth;
  };

  for (const g of groups) {
    getDepth(g.skill.id);
  }
  return depths;
}

export function LearningPathMap({
  skillGroups,
  masteryBySkillId,
  analyticsSkillById,
}: LearningPathMapProps) {
  const depths = computeDepths(skillGroups);
  const groupById = new Map(skillGroups.map((g) => [g.skill.id, g]));

  const stagesMap = new Map<number, SkillLessonsOut[]>();
  for (const group of skillGroups) {
    const depth = depths.get(group.skill.id) ?? 0;
    const list = stagesMap.get(depth) ?? [];
    list.push(group);
    stagesMap.set(depth, list);
  }

  const sortedStageKeys = [...stagesMap.keys()].sort((a, b) => a - b);

  return (
    <div className="space-y-6">
      {sortedStageKeys.map((stageIdx) => {
        const stageGroups = stagesMap.get(stageIdx) ?? [];
        const stageTitle =
          STAGE_NAMES[stageIdx] ?? `Chặng ${stageIdx + 1}`;

        return (
          <section key={stageIdx} className="space-y-3">
            <div className="flex items-center justify-between border-b border-slate-200 pb-2">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                {stageTitle}
              </h3>
              <span className="text-xs text-slate-400 tabular-nums">
                {`${stageGroups.length} chuyên đề`}
              </span>
            </div>

            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
              {stageGroups.map((group) => {
                const mastery = masteryBySkillId.get(group.skill.id);
                const detail = analyticsSkillById.get(group.skill.id);
                const status = mastery?.status ?? "not_started";
                const pct = mastery ? toPercentage(mastery.p_mastery) : 20;
                const firstLesson = group.lessons[0] ?? null;
                const allLessonsDone =
                  group.lessons.length > 0 &&
                  group.lessons.every((l) => l.progress.status === "completed");

                const unmetPrereqNames = group.prerequisite_skill_ids
                  .filter((pid) => {
                    const pm = masteryBySkillId.get(pid);
                    return pm?.status !== "mastered";
                  })
                  .map((pid) => groupById.get(pid)?.skill.name)
                  .filter((name): name is string => Boolean(name));

                const isLocked = unmetPrereqNames.length > 0;
                const isReviewDue =
                  detail?.review_due_at !== null &&
                  detail?.review_due_at !== undefined &&
                  new Date(detail.review_due_at).getTime() <= Date.now();

                const barColor =
                  status === "mastered"
                    ? "bg-emerald-500"
                    : status === "learning"
                      ? "bg-indigo-600"
                      : "bg-slate-300";

                return (
                  <div
                    key={group.skill.id}
                    className={`flex flex-col justify-between rounded-xl border bg-white p-4 transition-colors ${
                      status === "mastered"
                        ? "border-emerald-200"
                        : isLocked
                          ? "border-slate-200 bg-slate-50/50"
                          : "border-slate-200 hover:border-slate-300"
                    }`}
                  >
                    <div className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h4 className="text-sm font-bold text-slate-900">
                          {group.skill.name}
                        </h4>
                        {status === "mastered" ? (
                          <CheckCircle2
                            className="h-4 w-4 shrink-0 text-emerald-500"
                            aria-hidden="true"
                          />
                        ) : isLocked ? (
                          <Lock
                            className="h-3.5 w-3.5 shrink-0 text-slate-400"
                            aria-hidden="true"
                          />
                        ) : null}
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between text-xs text-slate-500">
                          <span>
                            {status === "mastered"
                              ? "Đã đạt"
                              : status === "learning"
                                ? "Đang học"
                                : "Chưa học"}
                          </span>
                          <span className="font-mono tabular-nums">
                            {`${pct}%`}
                          </span>
                        </div>
                        <div className="h-1.5 w-full overflow-hidden rounded-full bg-slate-100">
                          <div
                            className={`h-full rounded-full ${barColor}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>

                      {isReviewDue ? (
                        <p className="inline-flex items-center gap-1 text-[11px] font-medium text-indigo-600">
                          <Clock className="h-3 w-3" aria-hidden="true" />
                          <span>Đến hạn ôn tập</span>
                        </p>
                      ) : unmetPrereqNames.length > 0 ? (
                        <p className="text-[11px] text-slate-500">
                          {`Học trước: ${unmetPrereqNames.join(", ")}`}
                        </p>
                      ) : (
                        <p className="text-[11px] text-slate-400">
                          {allLessonsDone
                            ? "Đã hoàn thành bài giảng"
                            : `${group.lessons.length} bài giảng`}
                        </p>
                      )}
                    </div>

                    <div className="mt-4 flex items-center gap-2 border-t border-slate-100 pt-3">
                      {firstLesson ? (
                        <Link
                          to={`/lessons/${firstLesson.id}`}
                          className="flex-1 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-center text-xs font-medium text-slate-700 hover:bg-slate-50"
                        >
                          {allLessonsDone ? "Xem lại bài" : "Bài giảng"}
                        </Link>
                      ) : null}
                      <Link
                        to={`/practice?skill=${group.skill.id}`}
                        className="flex-1 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-center text-xs font-semibold text-indigo-700 hover:bg-indigo-100"
                      >
                        Luyện tập
                      </Link>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        );
      })}
    </div>
  );
}
