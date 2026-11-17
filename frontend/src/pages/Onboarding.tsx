import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { getGoalState, getPlan, putGoal } from "../api/goals";
import { startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type { GoalIn, GoalStateOut } from "../api/types";
import { PlanBadge } from "../components/goals/GoalStrip";
import { Alert } from "../components/ui/Alert";
import { ArrowRight, Check, primaryBtn } from "../components/ui/concept";
import { fmt1, MINUTE_PRESETS, TARGET_PRESETS } from "../lib/goals";
import { useCourse } from "../lib/useCourse";

function Chip({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={`cursor-pointer rounded-full border px-4 py-1.5 font-mono text-[12px] transition ${
        active
          ? "border-accent bg-accent text-white"
          : "border-line bg-paper-2 text-ink-2 hover:border-accent hover:text-accent-deep"
      }`}
    >
      {children}
    </button>
  );
}

function StepHead({ no, title, done }: { no: number; title: string; done: boolean }) {
  return (
    <div className="mb-5 flex items-center gap-3">
      <span
        className={`grid h-7 w-7 place-items-center rounded-full font-mono text-[12px] ${
          done ? "bg-accent text-white" : "border border-accent text-accent-deep"
        }`}
      >
        {done ? <Check size={13} /> : no}
      </span>
      <h2 className="font-serif text-[1.45rem] leading-tight font-medium">{title}</h2>
    </div>
  );
}

function GoalForm({
  sid,
  state,
  onSaved,
}: {
  sid: number;
  state: GoalStateOut;
  onSaved: () => void;
}) {
  const queryClient = useQueryClient();
  const g = state.goal;
  const [target, setTarget] = useState<number>(g?.target_percent ?? 75);
  const [minutes, setMinutes] = useState<number>(g?.daily_minutes ?? 30);
  const [examDate, setExamDate] = useState<string>(g?.exam_date ?? "");
  const save = useMutation({
    mutationFn: (payload: GoalIn) => putGoal(sid, payload),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.goal(sid) });
      void queryClient.invalidateQueries({ queryKey: queryKeys.planRoot });
      void queryClient.invalidateQueries({ queryKey: queryKeys.todayRoot });
      onSaved();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.mutate({
      target_percent: target,
      daily_minutes: minutes,
      exam_date: examDate || null,
    });
  };
  return (
    <form onSubmit={submit} className="space-y-6">
      <div>
        <div className="mono-label mb-2.5 !text-[10px]">Muốn đúng bao nhiêu % câu Part 5–6</div>
        <div className="flex flex-wrap items-center gap-2">
          {TARGET_PRESETS.map((t) => (
            <Chip key={t} active={target === t} onClick={() => setTarget(t)}>
              {t}%
            </Chip>
          ))}
          <input
            type="number"
            min={1}
            max={100}
            value={target}
            onChange={(e) => setTarget(Number(e.target.value))}
            aria-label="Mục tiêu phần trăm"
            className="w-20 rounded-lg border border-line bg-paper-2 px-3 py-1.5 font-mono text-[12px]"
          />
        </div>
      </div>
      <div>
        <div className="mono-label mb-2.5 !text-[10px]">Mỗi ngày học được</div>
        <div className="flex flex-wrap gap-2">
          {MINUTE_PRESETS.map((m) => (
            <Chip key={m} active={minutes === m} onClick={() => setMinutes(m)}>
              {m} phút
            </Chip>
          ))}
        </div>
      </div>
      <div>
        <label className="mono-label mb-2.5 block !text-[10px]" htmlFor="exam-date">
          Ngày thi (không bắt buộc)
        </label>
        <input
          id="exam-date"
          type="date"
          value={examDate}
          onChange={(e) => setExamDate(e.target.value)}
          className="rounded-lg border border-line bg-paper-2 px-3 py-2 font-mono text-[13px]"
        />
      </div>
      {save.isError ? (
        <Alert variant="error">
          {extractApiErrorMessage(save.error, "Không lưu được mục tiêu.")}
        </Alert>
      ) : null}
      <button type="submit" disabled={save.isPending} className={primaryBtn}>
        {save.isPending ? "Đang lưu…" : g ? "Lưu mục tiêu" : "Lưu và tiếp tục"}
        <ArrowRight />
      </button>
    </form>
  );
}

/** Thiết lập ban đầu: đặt mục tiêu rồi làm kiểm tra đầu vào. */
export function Onboarding() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { subject, sid, pending, chapters } = useCourse();
  const stateQuery = useQuery({
    queryKey: queryKeys.goal(sid),
    queryFn: () => getGoalState(sid),
    enabled: subject !== null,
  });
  const planQuery = useQuery({
    queryKey: queryKeys.plan(sid),
    queryFn: () => getPlan(sid),
    enabled: subject !== null && sid > 0,
  });
  const [editing, setEditing] = useState(false);
  const placementStart = useMutation({
    mutationFn: () => startSession({ subject_id: sid, mode: "placement" }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.practiceSessionsRoot });
      void queryClient.invalidateQueries({ queryKey: queryKeys.goal(sid) });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });

  if (pending || (subject && stateQuery.isPending)) {
    return (
      <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
        Đang tải…
      </div>
    );
  }
  if (!subject || stateQuery.isError || !stateQuery.data) {
    return (
      <div className="py-12">
        <Alert variant="error">Không tải được khóa học.</Alert>
      </div>
    );
  }
  const state = stateQuery.data;
  const hasGoal = state.goal !== null && !editing;
  const placement = state.placement;
  const placementDone = placement?.finished_at != null;
  const skillCount = chapters.reduce((a, c) => a + c.skills.length, 0);

  return (
    <div className="mx-auto max-w-3xl pt-12 pb-16">
      <span className="kicker">Bắt đầu · {subject.name}</span>
      <h1 className="mt-4 mb-2 font-serif text-[2.4rem] leading-[1.1] font-medium tracking-tight">
        Đặt mục tiêu, <em className="font-normal text-accent italic">kiểm tra đầu vào</em>.
      </h1>
      <p className="mb-10 text-ink-2">
        Hai bước, khoảng 15 phút. Lộ trình và việc mỗi ngày được tính theo kết quả này.
      </p>

      <section className="panel mb-6 p-6">
        <StepHead no={1} title="Mục tiêu" done={hasGoal} />
        {hasGoal && state.goal ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <dl className="flex flex-wrap gap-8 text-sm">
                <div>
                  <dt className="mono-label !text-[10px]">Mục tiêu</dt>
                  <dd className="font-serif text-[1.6rem]">{state.goal.target_percent}%</dd>
                </div>
                <div>
                  <dt className="mono-label !text-[10px]">Mỗi ngày</dt>
                  <dd className="font-serif text-[1.6rem]">{state.goal.daily_minutes} phút</dd>
                </div>
                <div>
                  <dt className="mono-label !text-[10px]">Ngày thi</dt>
                  <dd className="font-serif text-[1.6rem]">
                    {state.goal.exam_date
                      ? state.goal.exam_date.split("-").reverse().join("/")
                      : "–"}
                  </dd>
                </div>
              </dl>
              <button
                type="button"
                onClick={() => setEditing(true)}
                className="cursor-pointer font-mono text-[11.5px] text-accent-deep hover:underline"
              >
                Sửa
              </button>
            </div>
            {planQuery.data && planQuery.data.status !== "no_goal" ? (
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line bg-paper px-4 py-3 text-xs text-ink-2">
                <div className="flex flex-wrap items-center gap-2">
                  <PlanBadge plan={planQuery.data} />
                  <span>
                    Dự đoán hiện tại: <b className="text-ink">{fmt1(planQuery.data.current_percent)}%</b> · Cần luyện khoảng{" "}
                    <b className="text-ink">{planQuery.data.questions_needed} câu</b> ({planQuery.data.minutes_needed} phút)
                    {planQuery.data.minutes_needed_per_day !== null
                      ? ` · trung bình ${planQuery.data.minutes_needed_per_day} phút/ngày đến ngày thi`
                      : ""}
                  </span>
                </div>
              </div>
            ) : null}
          </div>
        ) : (
          <GoalForm sid={sid} state={state} onSaved={() => setEditing(false)} />
        )}
      </section>

      <section className={`panel p-6 ${hasGoal ? "" : "opacity-60"}`}>
        <StepHead no={2} title="Kiểm tra đầu vào" done={placementDone} />
        {placementDone && placement ? (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <p className="text-ink-2">
              Đúng <b className="text-ink">{placement.correct}</b>/{placement.total} câu. Năng lực
              ban đầu từng bài đã được xếp theo kết quả.
            </p>
            <div className="flex gap-3">
              <Link to={`/practice/sessions/${placement.session_id}`} className="font-mono text-[11.5px] text-accent-deep hover:underline">
                Xem bài làm
              </Link>
              <Link to="/" className={primaryBtn}>
                Vào học <ArrowRight />
              </Link>
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            <ul className="space-y-1.5 text-sm text-ink-2">
              <li>· 2 câu mỗi bài, {skillCount} bài, đoạn văn Part 6 làm trọn đoạn.</li>
              <li>· Không tính giờ. Nộp xong mới xem đáp án.</li>
              <li>· Chỉ đo năng lực ban đầu, không tính là đã học.</li>
            </ul>
            {placementStart.isError ? (
              <Alert variant="error">
                {extractApiErrorMessage(placementStart.error, "Không tạo được bài kiểm tra.")}
              </Alert>
            ) : null}
            <div className="flex flex-wrap items-center gap-4">
              {placement && !placementDone ? (
                <Link to={`/practice/sessions/${placement.session_id}`} className={primaryBtn}>
                  Làm tiếp <ArrowRight />
                </Link>
              ) : (
                <button
                  type="button"
                  disabled={!hasGoal || placementStart.isPending}
                  onClick={() => placementStart.mutate()}
                  className={primaryBtn}
                >
                  {placementStart.isPending ? "Đang tạo đề…" : "Bắt đầu kiểm tra"}
                  <ArrowRight />
                </button>
              )}
              <Link to="/" className="font-mono text-[11.5px] text-ink-3 hover:text-accent-deep">
                Bỏ qua, vào học luôn
              </Link>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
