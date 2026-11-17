import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { getSubjects } from "../api/content";
import { getPlan } from "../api/goals";
import { extractApiErrorMessage } from "../api/errors";
import { listSessions, startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
  PracticeSessionStartOut,
  PracticeSessionSummaryOut,
} from "../api/types";
import { Alert } from "../components/ui/Alert";
import {
  ArrowRight,
  monoLink,
  primaryBtn,
} from "../components/ui/concept";
import {
  MOCK_SECONDS_PER_QUESTION,
  MOCK_SIZE,
  MODE_LABELS,
  dayKey,
} from "../lib/course";
import { formatDurationMMSS } from "../lib/format";
import { useCourse, useCourseId } from "../lib/useCourse";
import { UnitTestList } from "../components/course/UnitTest";

const RULES = [
  "Mỗi câu chỉ trả lời một lần, không quay lại.",
  "Hết giờ hệ thống tự nộp bài.",
  "Câu bỏ qua hoặc chưa làm tính là sai.",
  "Nộp xong mới xem đáp án và giải thích.",
];

const TOTAL_MINUTES = Math.round((MOCK_SIZE * MOCK_SECONDS_PER_QUESTION) / 60);

function scoreOf(s: PracticeSessionSummaryOut): number {
  return s.total ? Math.round((100 * s.correct) / s.total) : 0;
}

function shortDate(iso: string): string {
  const [, m, d] = dayKey(new Date(iso)).split("-");
  return `${d}/${m}`;
}

function timeOfDay(iso: string): string {
  return new Intl.DateTimeFormat("vi-VN", {
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(new Date(iso));
}

function usedSeconds(s: PracticeSessionSummaryOut): number {
  if (!s.finished_at) return 0;
  const used = (Date.parse(s.finished_at) - Date.parse(s.started_at)) / 1000;
  return Math.min(used, s.total * MOCK_SECONDS_PER_QUESTION);
}

/** Điểm các lần thi gần nhất, cũ → mới. */
function ScoreChart({ items }: { items: PracticeSessionSummaryOut[] }) {
  const W = 560;
  const H = 170;
  const top = 22;
  const bottom = 26;
  const plotH = H - top - bottom;
  const slot = W / Math.max(items.length, 6);
  const barW = Math.min(36, slot * 0.56);
  const avg = items.reduce((a, s) => a + scoreOf(s), 0) / items.length;
  const avgY = top + plotH * (1 - avg / 100);
  return (
    <svg
      viewBox={`0 0 ${W} ${H}`}
      className="h-auto w-full"
      role="img"
      aria-label={`Điểm ${items.length} lần thi gần nhất, trung bình ${Math.round(avg)}%`}
    >
      {[0, 50, 100].map((v) => {
        const y = top + plotH * (1 - v / 100);
        return (
          <g key={v}>
            <line x1={0} x2={W} y1={y} y2={y} stroke="var(--color-line-soft)" />
            <text
              x={W}
              y={y - 4}
              textAnchor="end"
              className="fill-ink-3 font-mono text-[9px]"
            >
              {v}%
            </text>
          </g>
        );
      })}
      <line
        x1={0}
        x2={W}
        y1={avgY}
        y2={avgY}
        stroke="var(--color-gold-bright)"
        strokeDasharray="4 4"
      />
      {items.map((s, i) => {
        const score = scoreOf(s);
        const x = slot * i + (slot - barW) / 2;
        const h = Math.max(2, (plotH * score) / 100);
        const y = top + plotH - h;
        const last = i === items.length - 1;
        return (
          <g key={s.id}>
            <rect
              x={x}
              y={y}
              width={barW}
              height={h}
              rx={4}
              fill={last ? "var(--color-accent)" : "var(--color-accent-soft)"}
              stroke="var(--color-accent)"
              strokeWidth={last ? 0 : 1}
            />
            <text
              x={x + barW / 2}
              y={y - 6}
              textAnchor="middle"
              className={`font-mono text-[10px] ${last ? "fill-accent-deep" : "fill-ink-2"}`}
            >
              {score}
            </text>
            <text
              x={x + barW / 2}
              y={H - 8}
              textAnchor="middle"
              className="fill-ink-3 font-mono text-[9px]"
            >
              {shortDate(s.started_at)}
            </text>
          </g>
        );
      })}
    </svg>
  );
}

export function MockTest() {
  const courseId = useCourseId();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const course = useCourse(courseId);
  const planQuery = useQuery({
    queryKey: queryKeys.plan(courseId),
    queryFn: () => getPlan(courseId),
    enabled: courseId > 0,
  });
  const plan = planQuery.data;

  const subjectsQuery = useQuery({
    queryKey: queryKeys.subjects,
    queryFn: getSubjects,
  });
  const subject = subjectsQuery.data?.find((s) => s.id === courseId) ?? null;
  const sid = subject?.id ?? 0;
  const sessionsParams = { subject_id: sid, limit: 100 };
  const sessionsQuery = useQuery({
    queryKey: queryKeys.practiceSessions(sessionsParams),
    queryFn: () => listSessions(sessionsParams),
    enabled: subject !== null,
  });

  const startMutation = useMutation<PracticeSessionStartOut, unknown, void>({
    mutationFn: () =>
      startSession({ subject_id: sid, mode: "mock", size: MOCK_SIZE }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });

  const failed = [subjectsQuery, sessionsQuery].find(
    (q) => q.isError && !q.data
  );
  if (failed) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được dữ liệu">
          {extractApiErrorMessage(failed.error, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  if (subjectsQuery.isPending || (subject && sessionsQuery.isPending)) {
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

  const sessions = sessionsQuery.data ?? [];
  const openSession = sessions.find((s) => s.finished_at === null) ?? null;
  const openMock = openSession?.mode === "mock" ? openSession : null;
  const mockDone = sessions.filter(
    (s) => s.mode === "mock" && s.finished_at !== null
  );
  const chartItems = mockDone.slice(0, 10).reverse();
  const scores = mockDone.map(scoreOf);
  const best = scores.length ? Math.max(...scores) : null;
  const latest = scores.length ? scores[0] : null;
  const avg = scores.length
    ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length)
    : null;
  const openMockLeft = openMock?.deadline_at
    ? Math.max(0, Math.round((Date.parse(openMock.deadline_at) - now) / 1000))
    : null;

  const busy = startMutation.isPending;

  return (
    <div>
      <UnitTestList chapters={course.chapters} subjectId={sid} />
      <div className="flex flex-wrap items-end justify-between gap-5">
        <div>
          <h2 className="font-serif text-[1.7rem] leading-tight font-medium">
            Thi thử <em className="font-normal text-accent italic">toàn khóa</em>
          </h2>
          <p className="mt-1 text-ink-2">
            {MOCK_SIZE} câu trộn từ cả khóa · {TOTAL_MINUTES} phút · nộp xong mới xem đáp án
          </p>
          {plan ? (
            <p className="mt-1 font-mono text-[11.5px] text-accent-deep">
              Dự kiến nếu thi bây giờ:{" "}
              {plan.mock_expected_correct.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} ±{" "}
              {plan.mock_expected_sd.toLocaleString("vi-VN", { maximumFractionDigits: 1 })} câu đúng
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {openMock ? (
            <Link to={`/practice/sessions/${openMock.id}`} className={primaryBtn}>
              {openMockLeft ? "Làm tiếp bài thi" : "Xem kết quả bài thi"}
              <ArrowRight />
            </Link>
          ) : (
            <button
              type="button"
              disabled={busy}
              className={primaryBtn}
              onClick={() => startMutation.mutate()}
            >
              {busy ? "Đang tạo đề…" : `Bắt đầu thi · ${TOTAL_MINUTES} phút`}
              <ArrowRight />
            </button>
          )}
        </div>
      </div>
      {startMutation.isError ? (
        <p className="mt-3 text-sm text-rose-700">
          {extractApiErrorMessage(startMutation.error, "Không tạo được đề thi.")}
        </p>
      ) : null}
      {openMock ? (
        <p className="mt-3 font-mono text-[11.5px] text-accent-deep">
          Bài thi đang làm · {openMock.submitted}/{openMock.total} câu
          {openMockLeft ? ` · còn ${formatDurationMMSS(openMockLeft)}` : " · đã hết giờ"}
        </p>
      ) : openSession ? (
        <p className="mt-3 font-mono text-[11.5px] text-gold">
          Đang có phiên {MODE_LABELS[openSession.mode].toLowerCase()} dở · bắt đầu
          thi sẽ kết thúc phiên đó.
        </p>
      ) : null}

      <div className="mt-6 grid grid-cols-2 border-y border-line sm:grid-cols-4">
        {[
          { v: `${mockDone.length}`, u: "lần", l: "Đã thi" },
          { v: best === null ? "–" : `${best}`, u: best === null ? "" : "%", l: "Cao nhất" },
          { v: latest === null ? "–" : `${latest}`, u: latest === null ? "" : "%", l: "Gần nhất" },
          { v: avg === null ? "–" : `${avg}`, u: avg === null ? "" : "%", l: "Trung bình" },
        ].map((m) => (
          <div
            key={m.l}
            className="border-line px-6 py-5 first:pl-0 sm:border-l sm:first:border-l-0"
          >
            <div className="flex items-baseline gap-1 font-serif text-[2.2rem] leading-none font-medium tracking-tight">
              {m.v}
              <span className="text-base text-ink-2">{m.u}</span>
            </div>
            <div className="mono-label mt-2">{m.l}</div>
          </div>
        ))}
      </div>

      <div className="grid items-start gap-8 pt-10 lg:grid-cols-[1fr_300px]">
        <section className="panel overflow-hidden">
          <div className="flex items-baseline justify-between gap-4 px-6 pt-5 pb-3">
            <h2 className="font-serif text-[1.45rem] leading-tight font-medium">
              Kết quả các lần thi
            </h2>
            {chartItems.length > 1 ? (
              <span className="flex items-center gap-2 font-mono text-[10.5px] text-ink-3">
                <span className="inline-block w-5 border-t border-dashed border-gold-bright" />
                trung bình
              </span>
            ) : null}
          </div>
          {mockDone.length === 0 ? (
            <div className="border-t border-line-soft px-6 py-12 text-center">
              <p className="text-ink-2">Chưa có bài thi nào.</p>
              <p className="mt-1 font-mono text-[11px] text-ink-3">
                Thi một lần để biết mình đang ở đâu.
              </p>
            </div>
          ) : (
            <>
              {chartItems.length > 1 ? (
                <div className="px-6 pb-4">
                  <ScoreChart items={chartItems} />
                </div>
              ) : null}
              <div className="overflow-x-auto">
                <table className="w-full min-w-[520px] text-sm">
                  <thead>
                    <tr className="border-t border-line-soft text-left">
                      {["Lần", "Ngày", "Đúng", "Điểm", "Thời gian", ""].map((h) => (
                        <th key={h} className="mono-label px-6 py-2.5 !text-[10px] font-normal">
                          {h}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {mockDone.map((s, i) => {
                      const score = scoreOf(s);
                      return (
                        <tr key={s.id} className="border-t border-line-soft">
                          <td className="px-6 py-3 font-serif text-accent italic">
                            {String(mockDone.length - i).padStart(2, "0")}
                          </td>
                          <td className="px-6 py-3">
                            {shortDate(s.started_at)}
                            <span className="ml-2 font-mono text-[10.5px] text-ink-3">
                              {timeOfDay(s.started_at)}
                            </span>
                          </td>
                          <td className="px-6 py-3 font-mono text-[12px]">
                            {s.correct}/{s.total}
                          </td>
                          <td className="px-6 py-3">
                            <div className="flex items-center gap-2.5">
                              <div className="h-1 w-20 overflow-hidden rounded-full bg-accent/15">
                                <div
                                  className="h-full rounded-full bg-accent"
                                  style={{ width: `${score}%` }}
                                />
                              </div>
                              <span className="font-mono text-[11px]">{score}%</span>
                            </div>
                          </td>
                          <td className="px-6 py-3 font-mono text-[12px] text-ink-2">
                            {formatDurationMMSS(usedSeconds(s))}
                          </td>
                          <td className="px-6 py-3 text-right">
                            <Link to={`/practice/sessions/${s.id}`} className={monoLink}>
                              Xem lại
                            </Link>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </section>

        <aside className="flex flex-col gap-5">
          <div className="panel p-5">
            <div className="mono-label mb-3 !text-[10px]">Quy định</div>
            <ol className="border-t border-line">
              {RULES.map((r, i) => (
                <li
                  key={r}
                  className="flex items-baseline gap-4 border-b border-line-soft py-2.5 text-sm"
                >
                  <span className="font-serif text-accent italic">
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <span className="text-ink-2">{r}</span>
                </li>
              ))}
            </ol>
          </div>
          <div className="panel p-5">
            <div className="mono-label mb-3 !text-[10px]">Cấu trúc đề</div>
            <dl className="space-y-2 text-sm">
              {[
                ["Số câu", `${MOCK_SIZE}`],
                ["Thời gian", `${TOTAL_MINUTES} phút`],
                ["Mỗi câu", `${MOCK_SECONDS_PER_QUESTION} giây`],
                ["Nội dung", "Part 5 và đoạn văn Part 6"],
              ].map(([k, v]) => (
                <div key={k} className="flex justify-between gap-3">
                  <dt className="text-ink-3">{k}</dt>
                  <dd className="text-right font-medium">{v}</dd>
                </div>
              ))}
            </dl>
          </div>
        </aside>
      </div>
    </div>
  );
}
