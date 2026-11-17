import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getSkills, getSubjects, getUnits } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getSubjectLessons } from "../api/lessons";
import { getMastery } from "../api/mastery";
import { queryKeys } from "../api/queryKeys";
import type { SkillMasteryOut } from "../api/types";
import { Alert } from "../components/ui/Alert";
import { ghostBtn, LevelIcon } from "../components/ui/concept";
import {
  buildChapters,
  LEVEL_LABELS,
  QUEN_THRESHOLD,
  type Level,
  type SkillView,
} from "../lib/course";
import { learnPath } from "../lib/learn";
import { useCourseId } from "../lib/useCourse";

const MASTERY = 0.95;

function Radar({ skills }: { skills: SkillView[] }) {
  const size = 380;
  const c = size / 2;
  const R = 128;
  const n = skills.length;
  const pt = (i: number, r: number) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / n;
    return [c + r * Math.cos(a), c + r * Math.sin(a)] as const;
  };
  const poly = (vals: number[]) =>
    vals
      .map((v, i) => pt(i, R * v))
      .map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`)
      .join(" ");
  const rings = [0.25, 0.5, 0.75, 1];
  return (
    <svg viewBox={`-90 -6 ${size + 180} ${size + 12}`} className="mx-auto block w-full max-w-[560px]" role="img" aria-label="Bản đồ năng lực các bài">
      {rings.map((g) => (
        <polygon
          key={g}
          points={poly(Array(n).fill(g))}
          fill="none"
          stroke={g === 1 ? "rgb(22 42 75 / 0.24)" : "rgb(22 42 75 / 0.09)"}
        />
      ))}
      <polygon points={poly(Array(n).fill(MASTERY))} fill="none" stroke="var(--color-gold)" strokeDasharray="4 4" strokeWidth={1.2} />
      {skills.map((_, i) => {
        const [x, y] = pt(i, R);
        return <line key={i} x1={c} y1={c} x2={x} y2={y} stroke="rgb(22 42 75 / 0.09)" />;
      })}
      <polygon points={poly(skills.map((s) => (s.attempts ? s.pMastery : 0)))} fill="rgb(43 98 224 / 0.13)" stroke="var(--color-accent)" strokeWidth={1.7} />
      {skills.map((s, i) => {
        const [x, y] = pt(i, R * (s.attempts ? s.pMastery : 0));
        return <circle key={s.skill.id} cx={x} cy={y} r={3} fill="var(--color-accent)" />;
      })}
      {skills.map((s, i) => {
        const [x, y] = pt(i, R + 26);
        const anchor = Math.abs(x - c) < 8 ? "middle" : x > c ? "start" : "end";
        return (
          <g key={`l-${s.skill.id}`}>
            <text x={x} y={y - 2} textAnchor={anchor} className="fill-ink text-[11px] font-semibold">
              {s.short}
            </text>
            <text x={x} y={y + 11} textAnchor={anchor} className="fill-ink-3 font-mono text-[9.5px]">
              {s.attempts ? `${Math.round(s.pMastery * 100)}` : "—"}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function Mastery() {
  const courseId = useCourseId();
  const navigate = useNavigate();
  const [skillFilter, setSkillFilter] = useState<"all" | "unmastered" | "weak">("all");
  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });
  const subject = subjectsQuery.data?.find((s) => s.id === courseId) ?? null;
  const sid = subject?.id ?? 0;
  const enabled = subject !== null;
  const skillsQuery = useQuery({
    queryKey: queryKeys.skills(sid),
    queryFn: () => getSkills(sid),
    enabled,
  });
  const masteryQuery = useQuery({
    queryKey: queryKeys.mastery(sid),
    queryFn: () => getMastery(sid),
    enabled,
  });
  const lessonsQuery = useQuery({
    queryKey: queryKeys.lessons(sid),
    queryFn: () => getSubjectLessons(sid),
    enabled,
  });
  const unitsQuery = useQuery({
    queryKey: queryKeys.units(sid),
    queryFn: () => getUnits(sid),
    enabled,
  });
  const queries = [
    subjectsQuery,
    skillsQuery,
    masteryQuery,
    lessonsQuery,
    unitsQuery,
  ];
  const failed = queries.find((q) => q.isError && !q.data);
  if (failed) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được năng lực">
          {extractApiErrorMessage(failed.error, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  if (subjectsQuery.isPending || (enabled && queries.some((q) => q.isPending))) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  if (!subject) {
    return (
      <div className="py-12">
        <Alert variant="info">Chưa có khóa học nào.</Alert>
      </div>
    );
  }

  const chapters = buildChapters(
    skillsQuery.data ?? [],
    masteryQuery.data ?? [],
    lessonsQuery.data ?? [],
    unitsQuery.data ?? []
  );
  const all = chapters.flatMap((c) => c.skills);
  const masteryById = new Map<number, SkillMasteryOut>(
    (masteryQuery.data ?? []).map((m) => [m.skill_id, m])
  );
  const count = (l: Level) => all.filter((s) => s.level === l).length;
  const attempted = all.filter((s) => s.attempts > 0);
  const avg = attempted.length
    ? attempted.reduce((a, s) => a + s.pMastery, 0) / attempted.length
    : 0;
  const weakest = [...all]
    .filter((s) => s.level < 3)
    .sort((a, b) => a.pMastery - b.pMastery)
    .slice(0, 3);
  // Luyện từng bài nằm trong Bài học: mở mục Bài tập của bài đó
  const practice = (s: SkillView) => navigate(learnPath(s.skill, "bai-tap"));

  return (
    <div>
      <p className="mb-5 text-ink-2">
        Ước lượng từ mọi câu bạn đã trả lời trong khóa. Bài tập đạt mức <b>Quen</b> thì mục Bài tập được tính là xong.
      </p>

      <div className="grid grid-cols-2 border-y border-line sm:grid-cols-5">
        {([4, 3, 2, 1, 0] as Level[]).map((l) => (
          <div key={l} className="flex items-center gap-4 border-line px-6 py-5 first:pl-0 sm:border-l sm:first:border-l-0">
            <LevelIcon level={l} size={22} />
            <div>
              <div className="font-serif text-[2.2rem] leading-none font-medium">{count(l)}</div>
              <div className="mono-label mt-1.5">{LEVEL_LABELS[l]}</div>
            </div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-7 pt-10 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="panel px-6 py-5">
          <div className="mb-1 flex flex-wrap items-center justify-between gap-3">
            <h3 className="text-[0.98rem] font-semibold">Năng lực từng bài</h3>
            <div className="flex gap-4 font-mono text-[10.5px] text-ink-2">
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block w-5 border-t-2 border-accent" /> hiện tại
              </span>
              <span className="inline-flex items-center gap-1.5">
                <i className="inline-block w-5 border-t-2 border-dashed border-gold" /> ngưỡng thành thạo
              </span>
            </div>
          </div>
          <Radar skills={all} />
          <div className="mt-2 flex items-baseline gap-3 border-t border-line-soft pt-4">
            <span className="mono-label !text-[10px]">Trung bình các bài đã làm</span>
            <b className="font-serif text-3xl font-medium">{Math.round(avg * 100)}</b>
          </div>
        </div>

        <div className="flex flex-col gap-5">
          <div>
            <span className="kicker">Nên luyện thêm</span>
            <h3 className="mt-3 mb-2 font-serif text-[1.35rem] font-medium italic">
              {weakest.length ? `${weakest.length} bài yếu nhất` : "Đã thành thạo tất cả"}
            </h3>
            <ol>
              {weakest.map((s, i) => (
                <li key={s.skill.id} className="flex items-center gap-4 border-b border-line-soft py-3.5">
                  <span className="font-serif text-xl text-accent italic">{String(i + 1).padStart(2, "0")}</span>
                  <div className="min-w-0 flex-1">
                    <div className="font-semibold">{s.skill.name}</div>
                    <div className="font-mono text-[10.5px] text-ink-3">
                      {LEVEL_LABELS[s.level].toUpperCase()} ·{" "}
                      {s.attempts ? `${Math.round(s.pMastery * 100)}% · ${s.attempts} câu` : "chưa làm câu nào"}
                    </div>
                  </div>
                  <button type="button" onClick={() => practice(s)} className={ghostBtn}>
                    Làm bài tập
                  </button>
                </li>
              ))}
            </ol>
          </div>
          <div className="panel p-5 text-sm text-ink-2">
            <div className="mono-label mb-2 !text-[10px]">Cách tính mức</div>
            <p>
              Thành thạo khi năng lực ≥ {Math.round(MASTERY * 100)}%, Quen từ{" "}
              {Math.round(QUEN_THRESHOLD * 100)}%, Đã làm khi đã trả lời ít nhất một câu.
            </p>
          </div>
        </div>
      </div>

      <section className="pt-12">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-4">
          <div>
            <h2 className="font-serif text-[1.7rem] font-medium">Chi tiết theo chương</h2>
            <span className="mono-label !text-[10px]">
              dự đoán = xác suất làm đúng câu tiếp theo (1 − slip hoặc guess theo BKT)
            </span>
          </div>
          <div className="flex rounded-full border border-line bg-paper-2 p-1 font-mono text-[11px]">
            {(
              [
                ["all", `Tất cả · ${all.length}`],
                ["unmastered", `Chưa thành thạo · ${all.filter((s) => s.level < 3).length}`],
                ["weak", `Dưới 70% · ${all.filter((s) => s.pMastery < QUEN_THRESHOLD).length}`],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setSkillFilter(k)}
                className={`cursor-pointer rounded-full px-3 py-1 tracking-wide ${
                  skillFilter === k ? "bg-accent text-white" : "text-ink-2 hover:text-accent-deep"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div className="panel overflow-x-auto">
          <table className="w-full min-w-[700px] border-collapse text-sm">
            <thead>
              <tr className="mono-label text-left !text-[10px]">
                <th className="px-5 py-3 font-medium">Bài</th>
                <th className="px-5 py-3 font-medium">Mức</th>
                <th className="px-5 py-3 font-medium">Năng lực BKT</th>
                <th className="px-5 py-3 text-right font-medium">Dự đoán câu kế</th>
                <th className="px-5 py-3 text-right font-medium">Số câu</th>
                <th className="px-5 py-3 text-right font-medium">Thao tác</th>
              </tr>
            </thead>
            <tbody>
              {chapters.map((c) => {
                const visibleSkills = c.skills.filter((s) =>
                  skillFilter === "all"
                    ? true
                    : skillFilter === "unmastered"
                      ? s.level < 3
                      : s.pMastery < QUEN_THRESHOLD
                );
                if (visibleSkills.length === 0) return null;
                return [
                  <tr key={`c-${c.no}`} className="border-t border-line bg-paper/60">
                    <td colSpan={6} className="px-5 py-2 font-mono text-[10.5px] tracking-[0.1em] text-ink-2 uppercase">
                      Chương {c.no} · {c.title}
                    </td>
                  </tr>,
                  ...visibleSkills.map((s) => {
                    const m = masteryById.get(s.skill.id);
                    return (
                      <tr key={s.skill.id} className="border-t border-line-soft hover:bg-paper/40">
                        <td className="px-5 py-3">
                          <span className="flex items-center gap-3">
                            <LevelIcon level={s.level} />
                            <span className="font-medium">{s.skill.name}</span>
                          </span>
                        </td>
                        <td className="px-5 py-3 font-mono text-[10.5px] text-ink-2 uppercase">
                          {LEVEL_LABELS[s.level]}
                        </td>
                        <td className="px-5 py-3">
                          <div className="flex items-center gap-3">
                            <div className="h-1.5 w-28 overflow-hidden rounded-full bg-accent/15">
                              <div
                                className="h-full rounded-full bg-accent"
                                style={{ width: `${s.attempts ? Math.round(s.pMastery * 100) : 0}%` }}
                              />
                            </div>
                            <span className="font-mono text-[11px] text-ink-2">
                              {s.attempts ? `${Math.round(s.pMastery * 100)}%` : "—"}
                            </span>
                          </div>
                        </td>
                        <td className="px-5 py-3 text-right font-mono text-[11px] text-ink-2">
                          {m && m.attempts_count ? `${Math.round(m.predicted_correct * 100)}%` : "—"}
                        </td>
                        <td className="px-5 py-3 text-right font-serif text-base">{s.attempts}</td>
                        <td className="px-5 py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <Link
                              to={learnPath(s.skill, "ly-thuyet")}
                              className="rounded-full border border-line bg-paper px-2.5 py-1 font-mono text-[10px] text-ink-2 hover:border-accent hover:text-accent-deep"
                            >
                              Lý thuyết
                            </Link>
                            <Link
                              to={learnPath(s.skill, "bai-tap")}
                              className="rounded-full border border-accent/40 bg-paper-2 px-2.5 py-1 font-mono text-[10px] text-accent-deep hover:border-accent hover:bg-accent-soft"
                            >
                              Bài tập
                            </Link>
                          </div>
                        </td>
                      </tr>
                    );
                  }),
                ];
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
