import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Link, Navigate, useNavigate, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { extractApiErrorMessage } from "../api/errors";
import { getSubjects } from "../api/content";
import {
  completeLesson,
  getLesson,
  getSubjectLessons,
  openLesson,
  recordLessonProgress,
} from "../api/lessons";
import { startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type {
  LessonDetailOut,
  LessonProgressIn,
  LessonProgressOut,
  LessonProgressRecordOut,
  PracticeSessionStartOut,
} from "../api/types";
import { LessonSidebar, StepDot } from "../components/course/CourseSidebar";
import { LessonVideoPlayer } from "../components/lessons/LessonVideoPlayer";
import { Alert } from "../components/ui/Alert";
import { ArrowRight, Icon, LevelIcon, ghostBtn, primaryBtn } from "../components/ui/concept";
import { LEVEL_LABELS, type ChapterView, type SkillView } from "../lib/course";
import { toPercentage } from "../lib/format";
import {
  EXERCISE_SIZE,
  coursePath,
  isStepKey,
  learnPath,
  parseId,
  type StepRef,
} from "../lib/learn";
import { useCourse } from "../lib/useCourse";
import { PracticeSessionView } from "./PracticeSession";

const Loading = () => (
  <div className="py-24 text-center font-mono text-xs tracking-[0.16em] text-ink-3 uppercase">
    Đang tải…
  </div>
);

function invalidateLearning(queryClient: ReturnType<typeof useQueryClient>) {
  void queryClient.invalidateQueries({ queryKey: queryKeys.lessonsRoot });
  void queryClient.invalidateQueries({ queryKey: queryKeys.recommendationsRoot });
  void queryClient.invalidateQueries({ queryKey: queryKeys.todayRoot });
}

/** Video hoặc lý thuyết của một bài: tải nội dung, ghi nhận mở bài, đánh dấu đã học. */
function LessonContent({ lessonId, mode }: { lessonId: number; mode: "video" | "ly-thuyet" }) {
  const queryClient = useQueryClient();
  const openedRef = useRef<number | null>(null);
  const lessonQuery = useQuery({
    queryKey: queryKeys.lesson(lessonId),
    queryFn: () => getLesson(lessonId),
  });
  const hasData = Boolean(lessonQuery.data);

  useEffect(() => {
    if (!hasData || openedRef.current === lessonId) return;
    openedRef.current = lessonId;
    void openLesson(lessonId)
      .then((progress) => {
        queryClient.setQueryData<LessonDetailOut>(queryKeys.lesson(lessonId), (old) =>
          old && old.progress.status === "not_started" ? { ...old, progress } : old
        );
        invalidateLearning(queryClient);
      })
      .catch(() => {
        // Ghi nhận mở bài lỗi không chặn việc học.
      });
  }, [hasData, lessonId, queryClient]);

  const handleRecordProgress = useCallback(
    async (payload: LessonProgressIn): Promise<LessonProgressRecordOut> => {
      const out = await recordLessonProgress(lessonId, payload);
      const { just_completed: _justCompleted, ...progress } = out;
      void _justCompleted;
      queryClient.setQueryData<LessonDetailOut>(queryKeys.lesson(lessonId), (old) =>
        old ? { ...old, progress: progress as LessonProgressOut } : old
      );
      invalidateLearning(queryClient);
      return out;
    },
    [lessonId, queryClient]
  );

  const completeMutation = useMutation<LessonProgressOut, unknown, void>({
    mutationFn: () => completeLesson(lessonId),
    onSuccess: (progress) => {
      queryClient.setQueryData<LessonDetailOut>(queryKeys.lesson(lessonId), (old) =>
        old ? { ...old, progress } : old
      );
      invalidateLearning(queryClient);
    },
  });

  if (lessonQuery.isPending) return <Loading />;
  if (lessonQuery.isError && !lessonQuery.data) {
    return (
      <Alert variant="error" title="Không tải được bài">
        {extractApiErrorMessage(lessonQuery.error, "Vui lòng thử lại sau.")}
      </Alert>
    );
  }
  const lesson = lessonQuery.data;
  if (!lesson) return null;
  const done = lesson.progress.status === "completed";

  return (
    <>
      <h1 className="mt-3 font-serif text-[2rem] leading-[1.12] font-medium tracking-tight sm:text-[2.2rem]">
        {lesson.title}
      </h1>
      {lesson.prerequisites.length > 0 ? (
        <p className="mt-2 font-mono text-[11px] tracking-wide text-ink-3 uppercase">
          Cần biết trước: {lesson.prerequisites.map((p) => p.name).join(", ")}
        </p>
      ) : null}

      {mode === "video" && lesson.video ? (
        <div className="mt-6">
          <LessonVideoPlayer
            key={`${lesson.id}-${lesson.video.id}`}
            lessonId={lesson.id}
            video={lesson.video}
            initialProgress={lesson.progress}
            onRecordProgress={handleRecordProgress}
          />
          <p className="mt-3 text-sm text-ink-2">Xem gần hết video thì bài tự đánh dấu đã học.</p>
        </div>
      ) : (
        <div className="prose prose-slate prose-headings:font-serif prose-headings:font-medium prose-table:text-[14px] mt-6 max-w-none overflow-x-auto break-words">
          <Markdown remarkPlugins={[remarkGfm]}>{lesson.body}</Markdown>
        </div>
      )}

      {completeMutation.isError ? (
        <div className="mt-4">
          <Alert variant="error">
            {extractApiErrorMessage(completeMutation.error, "Không cập nhật được trạng thái bài.")}
          </Alert>
        </div>
      ) : null}
      <div className="mt-6 flex justify-center">
        <button
          type="button"
          disabled={done || completeMutation.isPending}
          onClick={() => completeMutation.mutate()}
          className={ghostBtn}
        >
          {done ? "✓ Đã học" : completeMutation.isPending ? "Đang lưu…" : "✓ Đánh dấu đã học"}
        </button>
      </div>
    </>
  );
}

/** Bài tập của một bài: giới thiệu và nút bắt đầu, hoặc phiên đang làm ngay trong khung. */
function ExerciseContent({
  subjectId,
  view,
  sessionId,
}: {
  subjectId: number;
  view: SkillView;
  sessionId: number | null;
}) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const startMutation = useMutation<PracticeSessionStartOut, unknown, void>({
    mutationFn: () =>
      startSession({
        subject_id: subjectId,
        mode: "practice",
        skill_ids: [view.skill.id],
        size: EXERCISE_SIZE,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.practiceSessionsRoot });
      void queryClient.invalidateQueries({ queryKey: queryKeys.recommendationsRoot });
      navigate(`${learnPath(view.skill, "bai-tap")}/${res.session.id}`);
    },
  });

  if (sessionId !== null) {
    return <PracticeSessionView key={sessionId} sessionId={sessionId} />;
  }

  const pct = toPercentage(view.pMastery);
  return (
    <>
      <h1 className="mt-3 font-serif text-[2rem] leading-[1.12] font-medium tracking-tight sm:text-[2.2rem]">
        Bài tập · {view.skill.name}
      </h1>
      <div className="mt-6 grid grid-cols-3 border-y border-line">
        {[
          { v: `${EXERCISE_SIZE}`, u: "câu", l: "Mỗi lượt" },
          { v: LEVEL_LABELS[view.level], u: "", l: "Mức hiện tại" },
          { v: view.attempts > 0 ? `${pct}` : "–", u: view.attempts > 0 ? "%" : "", l: `Đã làm ${view.attempts} câu` },
        ].map((m) => (
          <div key={m.l} className="border-l border-line px-5 py-4 first:border-l-0 first:pl-0">
            <div className="flex items-baseline gap-1 font-serif text-[1.6rem] leading-none font-medium">
              {m.v}
              <span className="text-sm text-ink-2">{m.u}</span>
            </div>
            <div className="mono-label mt-2 !text-[10px]">{m.l}</div>
          </div>
        ))}
      </div>
      <ul className="mt-5 space-y-1.5 text-[14.5px] text-ink-2">
        <li>Câu hỏi chọn ngẫu nhiên từ bài này, có giải thích ngay sau mỗi câu.</li>
        <li>Đạt mức Quen (70%) thì mục Bài tập được đánh dấu xong.</li>
      </ul>
      {startMutation.isError ? (
        <p className="mt-4 text-sm text-rose-700">
          {extractApiErrorMessage(startMutation.error, "Không tạo được bài tập.")}
        </p>
      ) : null}
      <div className="mt-6">
        <button
          type="button"
          disabled={startMutation.isPending}
          onClick={() => startMutation.mutate()}
          className={primaryBtn}
        >
          {startMutation.isPending
            ? "Đang tạo…"
            : view.attempts > 0
              ? `Làm thêm ${EXERCISE_SIZE} câu`
              : `Bắt đầu ${EXERCISE_SIZE} câu`}
          <ArrowRight />
        </button>
      </div>
    </>
  );
}

function StepNav({
  prev,
  next,
  subjectId,
}: {
  prev: StepRef | null;
  next: StepRef | null;
  subjectId: number;
}) {
  const label = (r: StepRef) => `${r.step.label} · ${r.view.short}`;
  return (
    <nav className="mt-8 flex flex-wrap items-stretch justify-between gap-3 border-t border-line pt-5">
      {prev ? (
        <Link
          to={learnPath(prev.view.skill, prev.step.key)}
          className="flex min-w-[200px] flex-col gap-0.5 rounded-2xl border border-line bg-paper-2 px-5 py-3 hover:border-accent"
        >
          <span className="mono-label !mt-0 !text-[10px]">← Trước</span>
          <span className="font-semibold">{label(prev)}</span>
        </Link>
      ) : (
        <span />
      )}
      {next ? (
        <Link
          to={learnPath(next.view.skill, next.step.key)}
          className="flex min-w-[200px] flex-col gap-0.5 rounded-2xl bg-accent px-5 py-3 text-right text-white hover:bg-accent-deep"
        >
          <span className="font-mono text-[10px] tracking-[0.14em] text-white/75 uppercase">
            Tiếp theo →
          </span>
          <span className="font-semibold">{label(next)}</span>
        </Link>
      ) : (
        <Link to={`/courses/${subjectId}/kiem-tra`} className={primaryBtn}>
          Hết khóa · Thi thử <ArrowRight />
        </Link>
      )}
    </nav>
  );
}

const SIDEBAR_KEY = "adaptive_learn_sidebar";

function readSidebarPref(): boolean {
  try {
    return window.localStorage.getItem(SIDEBAR_KEY) !== "hidden";
  } catch {
    return true;
  }
}

function writeSidebarPref(open: boolean) {
  try {
    window.localStorage.setItem(SIDEBAR_KEY, open ? "shown" : "hidden");
  } catch {
    // Không lưu được thì chỉ mất ghi nhớ lựa chọn.
  }
}

const TocIcon = () => (
  <Icon
    size={16}
    d={
      <>
        <path d="M4 6h16M4 12h10M4 18h16" />
      </>
    }
  />
);

export function Learn() {
  const params = useParams<{
    subjectId: string;
    skillId: string;
    step: string;
    sessionId: string;
  }>();
  const course = useCourse(parseId(params.subjectId) ?? -1);
  const skillId = parseId(params.skillId);
  const sessionId = parseId(params.sessionId);
  const [sidebarOpen, setSidebarOpen] = useState(readSidebarPref);
  const toggleSidebar = () => {
    setSidebarOpen((v) => {
      writeSidebarPref(!v);
      return !v;
    });
  };

  if (course.failedError) {
    return (
      <div className="py-12">
        <Alert variant="error" title="Không tải được khóa học">
          {extractApiErrorMessage(course.failedError, "Vui lòng thử lại sau.")}
        </Alert>
      </div>
    );
  }
  if (course.pending) return <Loading />;
  if (!course.subject) return <Navigate to="/courses" replace />;

  const forSkill = course.steps.filter((r) => r.view.skill.id === skillId);
  if (forSkill.length === 0) return <Navigate to={coursePath(course.subject.id)} replace />;
  const stepKey = isStepKey(params.step) ? params.step : null;
  const active = forSkill.find((r) => r.step.key === stepKey);
  if (!active) return <Navigate to={learnPath(forSkill[0].view.skill, forSkill[0].step.key)} replace />;

  const i = course.steps.indexOf(active);
  const prev = i > 0 ? course.steps[i - 1] : null;
  const next = i < course.steps.length - 1 ? course.steps[i + 1] : null;
  const inSession = active.step.key === "bai-tap" && sessionId !== null;

  return (
    <div
      className={`grid items-start gap-7 pt-6 ${
        sidebarOpen ? "lg:grid-cols-[320px_1fr]" : "mx-auto max-w-[960px]"
      }`}
    >
      {sidebarOpen ? (
        <div className="lg:sticky lg:top-6 lg:max-h-[calc(100vh-3rem)] lg:overflow-y-auto lg:overscroll-contain lg:pb-1 [scrollbar-width:thin]">
          <LessonSidebar
            chapters={course.chapters}
            steps={course.steps}
            active={active}
            onHide={toggleSidebar}
          />
          <SkillCard view={active.view} chapter={active.chapter} />
        </div>
      ) : null}
      <main className="min-w-0">
        {!sidebarOpen ? (
          <button
            type="button"
            onClick={toggleSidebar}
            className={`${ghostBtn} mb-4`}
          >
            <TocIcon /> Mục lục · Bài {active.lessonNo} · {active.view.short}
          </button>
        ) : null}
        <div className="panel px-5 py-7 sm:px-10">
          {!inSession ? (
            <div className="flex items-start justify-between gap-4">
              <span className="kicker">
                Chương {active.chapter.no} · Bài {active.lessonNo} · {active.step.label}
              </span>
              <span className="flex items-center gap-2 font-mono text-[10.5px] text-ink-3 uppercase">
                <StepDot status={active.step.status} />
                {active.step.status === 2 ? "Đã xong" : active.step.status === 1 ? "Đang học" : "Chưa học"}
              </span>
            </div>
          ) : null}
          {active.step.key === "bai-tap" ? (
            <ExerciseContent subjectId={course.sid} view={active.view} sessionId={sessionId} />
          ) : active.view.lesson ? (
            <LessonContent
              key={`${active.view.lesson.id}-${active.step.key}`}
              lessonId={active.view.lesson.id}
              mode={active.step.key}
            />
          ) : null}
          <StepNav prev={prev} next={next} subjectId={course.sid} />
        </div>
      </main>
    </div>
  );
}

/** Năng lực của người học ở bài đang mở: mức, năng lực dự đoán, bước để lên mức tiếp. */
function SkillCard({ view, chapter }: { view: SkillView; chapter: ChapterView }) {
  const pct = Math.round(view.pMastery * 100);
  const nextHint =
    view.level >= 4
      ? "Đã vững: bài sẽ được đưa vào lịch ôn giãn cách."
      : view.level === 3
        ? "Đạt kiểm tra chương từ 80% để lên mức Vững."
        : view.level === 2
          ? "Năng lực từ 95% là Thành thạo."
          : "Năng lực từ 70% là Quen; làm bài tập để hệ thống ước lượng.";
  return (
    <section className="panel mt-4 p-5">
      <div className="mono-label !text-[10px]">Năng lực của bạn ở bài này</div>
      <div className="mt-3 flex items-center gap-3">
        <LevelIcon level={view.level} size={22} />
        <div className="flex items-baseline gap-1 font-serif text-[1.7rem] leading-none font-medium">
          {view.attempts > 0 ? pct : "–"}
          {view.attempts > 0 ? <span className="text-sm text-ink-2">%</span> : null}
        </div>
        <span className="ml-auto rounded border border-line px-2 py-0.5 font-mono text-[10px] text-ink-2 uppercase">
          {LEVEL_LABELS[view.level]}
        </span>
      </div>
      <div className="relative mt-3 h-1.5 rounded-full bg-accent/15">
        <div
          className="h-full rounded-full bg-accent"
          style={{ width: `${view.attempts > 0 ? pct : 0}%` }}
        />
        <span className="absolute top-[-3px] left-[70%] h-3 w-px bg-ink-3" title="Quen 70%" />
        <span className="absolute top-[-3px] left-[95%] h-3 w-px bg-ink-3" title="Thành thạo 95%" />
      </div>
      <div className="mt-1 flex justify-between font-mono text-[9.5px] text-ink-3">
        <span>{view.attempts} câu đã làm</span>
        <span>70 · 95</span>
      </div>
      <p className="mt-3 text-[12.5px] text-ink-2">{nextHint}</p>
      <div className="mt-3 border-t border-dashed border-line pt-3 font-mono text-[10.5px] text-ink-3">
        Kiểm tra chương {chapter.no}:{" "}
        {chapter.test
          ? `tốt nhất ${Math.round(chapter.test.best_score)}%${chapter.test.passed ? " · đạt" : ""}`
          : "chưa làm"}
      </div>
    </section>
  );
}

/** Đường dẫn cũ /lessons/:id chuyển sang khung học mới. */
export function LessonRedirect() {
  const { id } = useParams<{ id: string }>();
  const lessonId = parseId(id);
  const target = useQuery({
    queryKey: ["lesson-location", lessonId],
    enabled: lessonId !== null,
    queryFn: async () => {
      for (const subject of await getSubjects()) {
        const groups = await getSubjectLessons(subject.id);
        for (const g of groups) {
          const lesson = g.lessons.find((l) => l.id === lessonId);
          if (lesson) {
            return learnPath(
              { id: g.skill.id, subject_id: subject.id },
              lesson.has_video ? "video" : "ly-thuyet"
            );
          }
        }
      }
      return "/courses";
    },
  });
  if (lessonId === null || target.isError) return <Navigate to="/courses" replace />;
  if (!target.data) return <Loading />;
  return <Navigate to={target.data} replace />;
}
