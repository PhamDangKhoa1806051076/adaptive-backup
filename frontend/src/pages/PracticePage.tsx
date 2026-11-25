import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCourse, useCourses } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import {
  useAbandonCurrentSession,
  useCurrentSession,
  useStartSession,
} from "../api/practice";
import type { CourseDetailOut, SessionOut, StartSessionIn } from "../api/types";
import { TreeLeafItem, TreeUnitBranch } from "../components/CourseTree";
import { IconBook, IconPanelToggle } from "../components/Icons";
import { OpenSessionDialog } from "../components/PracticeDialogs";
import { describeSession } from "../components/practiceMeta";
import { usePanelCollapsed } from "../hooks/usePanelCollapsed";

const DIFFICULTIES: { value: 1 | 2 | 3 | null; label: string }[] = [
  { value: null, label: "Tất cả" },
  { value: 1, label: "Cơ bản" },
  { value: 2, label: "Trung bình" },
  { value: 3, label: "Nâng cao" },
];

const SIZES = [5, 10, 15, 20] as const;

function ResumeBanner({
  session,
  course,
  onContinue,
  onAbandon,
  abandoning,
  abandonError,
}: {
  session: SessionOut;
  course: CourseDetailOut | undefined;
  onContinue: () => void;
  onAbandon: () => void;
  abandoning: boolean;
  abandonError: string | null;
}) {
  const [confirming, setConfirming] = useState(false);
  const info = describeSession(session, course);

  return (
    <section className="rounded-[18px] bg-brand-tint px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="eyebrow rounded-full bg-white px-2.5 py-1 text-[10px] text-brand-ink">
              Đang làm dở
            </span>
            <p className="truncate text-[15px] font-medium text-ink">{info.title}</p>
          </div>
          <p className="mt-1 text-[13px] text-ink-2">
            Đã làm {session.answered}/{session.total} câu · {info.modeLabel}
          </p>
          {abandonError && <p className="mt-1.5 text-[12px] text-warn">{abandonError}</p>}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {confirming ? (
            <>
              <button
                type="button"
                disabled={abandoning}
                onClick={() => setConfirming(false)}
                className="h-[38px] rounded-full px-3 text-[13px] text-muted hover:text-ink"
              >
                Giữ lại
              </button>
              <button
                type="button"
                disabled={abandoning}
                onClick={onAbandon}
                className="h-[38px] rounded-full bg-[#FCF1EB] px-4 text-[13px] font-medium text-warn hover:brightness-95 disabled:opacity-50"
              >
                {abandoning ? "Đang bỏ..." : "Xác nhận bỏ phiên"}
              </button>
            </>
          ) : (
            <button
              type="button"
              disabled={abandoning}
              onClick={() => setConfirming(true)}
              className="h-[38px] rounded-full px-3 text-[13px] text-muted hover:text-warn"
            >
              Bỏ phiên này
            </button>
          )}
          <button
            type="button"
            onClick={onContinue}
            className="h-[38px] rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black"
          >
            Làm tiếp
          </button>
        </div>
      </div>
    </section>
  );
}

function LessonExercisesTreePanel({
  course,
  currentSession,
  starting,
  collapsed,
  onToggleCollapse,
  onContinueSession,
  onStartLesson,
}: {
  course: CourseDetailOut;
  currentSession: SessionOut | undefined | null;
  starting: boolean;
  collapsed: boolean;
  onToggleCollapse: () => void;
  onContinueSession: (sessionId: number) => void;
  onStartLesson: (lessonId: number) => void;
}) {
  const unitsWithExercises = course.units
    .map((u) => ({
      ...u,
      lessons: u.lessons.filter((l) => l.exercise_count > 0),
    }))
    .filter((u) => u.lessons.length > 0);

  const [unitOverrides, setUnitOverrides] = useState<Record<number, boolean>>({});
  const isUnitOpen = (unitId: number) => unitOverrides[unitId] ?? true;
  const allOpen = unitsWithExercises.every((u) => isUnitOpen(u.id));
  const totalLessons = unitsWithExercises.reduce((sum, u) => sum + u.lessons.length, 0);

  const toggleAll = () => {
    const next = !allOpen;
    const map: Record<number, boolean> = {};
    for (const u of unitsWithExercises) {
      map[u.id] = next;
    }
    setUnitOverrides(map);
  };

  if (collapsed) {
    return (
      <section className="min-w-0 rounded-[22px] bg-white">
        {/* Desktop: thanh dọc thu gọn giống NotebookLM */}
        <div className="hidden flex-col items-center gap-4 px-2 py-5 xl:flex">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={false}
            aria-label="Mở mục lục bài học"
            title="Mở mục lục bài học"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-page hover:text-ink"
          >
            <IconPanelToggle side="right" size={18} />
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title={`Bài tập theo bài học (${totalLessons} bài)`}
            className="flex flex-col items-center gap-1.5 rounded-[14px] px-1.5 py-2.5 text-brand-ink transition hover:bg-brand-soft"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-brand-soft">
              <IconBook size={17} />
            </span>
            <span className="text-[11px] font-medium text-muted">{totalLessons} bài</span>
          </button>
        </div>

        {/* Mobile / tablet: thanh ngang thu gọn 1 dòng */}
        <div className="flex items-center justify-between gap-3 px-4 py-3.5 xl:hidden">
          <div className="min-w-0">
            <p className="text-[15px] font-medium text-ink">Bài tập theo bài học</p>
            <p className="text-[12px] text-muted">
              {course.title} · {totalLessons} bài
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={false}
            aria-label="Mở mục lục bài học"
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-page px-3.5 text-[12px] font-medium text-ink hover:bg-brand-soft hover:text-brand-ink"
          >
            <IconPanelToggle side="right" size={16} />
            Mở
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="min-w-0 rounded-[22px] bg-white px-4 py-5 sm:px-6 sm:py-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[20px] font-medium text-ink">Bài tập theo bài học</h2>
          <p className="mt-1 text-[13px] text-muted">
            Theo cây chương và bài giảng của khóa đang chọn.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={true}
          aria-label="Thu gọn mục lục bài học"
          title="Thu gọn mục lục bài học"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-page hover:text-ink"
        >
          <IconPanelToggle side="right" size={18} />
        </button>
      </div>

      {unitsWithExercises.length === 0 ? (
        <p className="mt-5 text-[13px] text-muted">
          Khóa học này chưa có bài tập riêng theo bài.
        </p>
      ) : (
        <div className="mt-4">
          <div className="flex items-center justify-between gap-2 rounded-[14px] bg-page px-3.5 py-2.5">
            <span className="flex min-w-0 items-center gap-2">
              <IconBook size={15} className="shrink-0 text-brand-ink" />
              <span className="truncate text-[13px] font-medium text-ink">{course.title}</span>
            </span>
            {unitsWithExercises.length > 1 && (
              <button
                type="button"
                onClick={toggleAll}
                className="shrink-0 text-[11.5px] font-medium text-brand-ink hover:underline"
              >
                {allOpen ? "Thu gọn" : "Mở hết"}
              </button>
            )}
          </div>

          <div className="ml-3 mt-3 space-y-3 border-l border-line pl-4">
            {unitsWithExercises.map((unit) => (
              <TreeUnitBranch
                key={unit.id}
                position={unit.position}
                title={unit.title}
                countLabel={`${unit.lessons.length} bài`}
                withConnector
                open={isUnitOpen(unit.id)}
                onToggle={() =>
                  setUnitOverrides((prev) => ({
                    ...prev,
                    [unit.id]: !isUnitOpen(unit.id),
                  }))
                }
              >
                {unit.lessons.map((lesson) => {
                  const isCurrentLesson =
                    currentSession?.mode === "lesson_exercise" &&
                    currentSession.lesson_id === lesson.id;

                  return (
                    <TreeLeafItem key={lesson.id}>
                      <div className="rounded-[14px] border border-line bg-white px-3.5 py-3">
                        <p className="text-[13.5px] font-medium leading-snug text-ink">
                          {lesson.title}
                        </p>
                        <div className="mt-2 flex items-center justify-between gap-2">
                          <span className="text-[12px] text-muted">
                            {lesson.exercise_count} câu bài tập
                          </span>
                          {isCurrentLesson && currentSession ? (
                            <button
                              type="button"
                              onClick={() => onContinueSession(currentSession.id)}
                              className="h-[30px] shrink-0 rounded-full bg-brand-soft px-3 text-[12px] font-medium text-brand-ink hover:brightness-95"
                            >
                              Làm tiếp
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={starting}
                              onClick={() => onStartLesson(lesson.id)}
                              className="h-[30px] shrink-0 rounded-full border border-field bg-white px-3 text-[12px] font-medium text-ink hover:bg-brand-soft disabled:opacity-50"
                            >
                              Làm bài
                            </button>
                          )}
                        </div>
                      </div>
                    </TreeLeafItem>
                  );
                })}
              </TreeUnitBranch>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}

/** Trang trung tâm Luyện tập: chọn kỹ năng luyện hoặc mở bài tập theo bài học. */
export function PracticePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const courses = useCourses();
  const list = courses.data ?? [];
  const selectedCourse = list.find((c) => String(c.id) === params.get("khoa")) ?? list[0];
  const courseId = selectedCourse?.id;

  const courseDetail = useCourse(courseId);
  const currentSession = useCurrentSession(courseId);
  const startSession = useStartSession();
  const abandonCurrent = useAbandonCurrentSession(courseId);

  // ?ky-nang=id: mở sẵn kỹ năng được gợi ý (từ Dashboard, trang Năng lực)
  const [pickedSkillId, setPickedSkillId] = useState<number | null>(
    () => Number(params.get("ky-nang")) || null
  );
  const [difficulty, setDifficulty] = useState<1 | 2 | 3 | null>(null);
  const [size, setSize] = useState<number>(5);
  const [pendingStart, setPendingStart] = useState<StartSessionIn | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [treeCollapsed, toggleTree] = usePanelCollapsed("luma_practice_tree_collapsed");

  const skills = courseDetail.data?.skills ?? [];
  const effectiveSkill =
    skills.find((s) => s.id === pickedSkillId && s.practice_question_count > 0) ??
    skills.find((s) => s.practice_question_count > 0) ??
    null;

  const launchSession = async (payload: StartSessionIn) => {
    setStartError(null);
    try {
      const session = await startSession.mutateAsync(payload);
      setPendingStart(null);
      navigate(`/luyen-tap/${session.id}`);
    } catch (err) {
      setStartError(extractApiErrorMessage(err, "Không mở được phiên làm bài."));
    }
  };

  const requestStart = (payload: StartSessionIn) => {
    setStartError(null);
    if (currentSession.data) {
      setPendingStart(payload);
      return;
    }
    void launchSession(payload);
  };

  const handleStartPractice = () => {
    if (!courseId || !effectiveSkill) {
      return;
    }
    requestStart({
      course_id: courseId,
      mode: "practice",
      skill_id: effectiveSkill.id,
      difficulty,
      size,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-medium text-ink">Luyện tập</h1>
          <p className="mt-1 text-[13px] text-muted">
            Chọn kỹ năng muốn rèn hoặc làm bài tập theo từng bài học.
          </p>
        </div>
        {list.length > 1 && (
          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Chọn khóa học">
            {list.map((c) => (
              <button
                key={c.id}
                type="button"
                role="tab"
                aria-selected={c.id === courseId}
                onClick={() => {
                  setStartError(null);
                  setParams({ khoa: String(c.id) }, { replace: true });
                }}
                className={`h-[38px] max-w-[260px] truncate rounded-full px-4 text-[13px] transition ${
                  c.id === courseId
                    ? "bg-ink font-medium text-white"
                    : "bg-white text-ink hover:bg-brand-soft"
                }`}
              >
                {c.title}
              </button>
            ))}
          </div>
        )}
      </div>

      {courses.isPending && <div className="h-60 animate-pulse rounded-[22px] bg-white" />}
      {!courses.isPending && list.length === 0 && (
        <section className="rounded-[22px] bg-white px-6 py-10 text-center text-[14px] text-muted">
          {courses.error ? "Không tải được danh sách khóa học." : "Chưa có khóa học nào."}
        </section>
      )}

      {selectedCourse && (
        <>
          {currentSession.data && (
            <ResumeBanner
              key={currentSession.data.id}
              session={currentSession.data}
              course={courseDetail.data}
              onContinue={() => navigate(`/luyen-tap/${currentSession.data!.id}`)}
              onAbandon={() => abandonCurrent.mutate(currentSession.data!.id)}
              abandoning={abandonCurrent.isPending}
              abandonError={
                abandonCurrent.error
                  ? extractApiErrorMessage(abandonCurrent.error, "Không bỏ được phiên này.")
                  : null
              }
            />
          )}

          {courseDetail.isPending && (
            <div className="h-72 animate-pulse rounded-[22px] bg-white" />
          )}
          {courseDetail.error && (
            <section className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
              {extractApiErrorMessage(courseDetail.error, "Không tải được thông tin khóa học.")}
            </section>
          )}

          {courseDetail.data && (
            <div
              className={`grid gap-6 ${
                treeCollapsed
                  ? "xl:grid-cols-[minmax(0,1fr)_68px]"
                  : "xl:grid-cols-[minmax(0,1fr)_380px]"
              }`}
            >
              {/* Cột trái: Luyện theo kỹ năng */}
              <section className="min-w-0 rounded-[22px] bg-white px-4 py-5 sm:px-6 sm:py-6">
                <h2 className="text-[20px] font-medium text-ink">Luyện theo kỹ năng</h2>
                <p className="mt-1 text-[13px] text-muted">
                  Ưu tiên câu bạn chưa làm và câu từng làm sai.
                </p>

                {skills.length === 0 ? (
                  <p className="mt-5 text-[13px] text-muted">Khóa học chưa có danh mục kỹ năng.</p>
                ) : (
                  <div className="mt-5 space-y-2.5" role="radiogroup" aria-label="Chọn kỹ năng">
                    {skills.map((skill) => {
                      const disabled = skill.practice_question_count === 0;
                      const active = effectiveSkill?.id === skill.id;
                      return (
                        <button
                          key={skill.id}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          disabled={disabled}
                          onClick={() => {
                            setStartError(null);
                            setPickedSkillId(skill.id);
                          }}
                          className={`flex w-full flex-col items-start gap-2.5 rounded-[16px] border px-4 py-3.5 text-left transition sm:flex-row sm:items-center sm:justify-between sm:gap-4 ${
                            disabled
                              ? "cursor-not-allowed border-line bg-page/60 opacity-55"
                              : active
                                ? "border-brand bg-brand-soft/60"
                                : "border-line bg-white hover:border-brand/50"
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-[15px] font-medium text-ink">{skill.name}</p>
                            {skill.description && (
                              <p className="mt-0.5 line-clamp-2 text-[12px] leading-relaxed text-muted">
                                {skill.description}
                              </p>
                            )}
                          </div>
                          <span className="shrink-0 rounded-full bg-page px-3 py-1 text-[12px] text-muted">
                            {skill.practice_question_count} câu luyện tập
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}

                <div className="mt-5 flex flex-wrap items-center gap-x-6 gap-y-4 border-t border-line pt-5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-medium text-muted">Độ khó</span>
                    {DIFFICULTIES.map((d) => (
                      <button
                        key={String(d.value)}
                        type="button"
                        onClick={() => {
                          setStartError(null);
                          setDifficulty(d.value);
                        }}
                        className={`h-[32px] rounded-full px-3 text-[12px] transition ${
                          difficulty === d.value
                            ? "bg-ink font-medium text-white"
                            : "bg-page text-ink hover:bg-brand-soft"
                        }`}
                      >
                        {d.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-[12px] font-medium text-muted">Số câu</span>
                    {SIZES.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => {
                          setStartError(null);
                          setSize(n);
                        }}
                        className={`h-[32px] min-w-[36px] rounded-full px-3 text-[12px] transition ${
                          size === n
                            ? "bg-ink font-medium text-white"
                            : "bg-page text-ink hover:bg-brand-soft"
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                </div>

                {effectiveSkill && effectiveSkill.practice_question_count < size && (
                  <p className="mt-3 text-[12px] text-muted">
                    Kỹ năng này hiện có {effectiveSkill.practice_question_count} câu luyện tập,
                    hệ thống sẽ lấy tối đa số câu hiện có.
                  </p>
                )}

                {startError && !pendingStart && (
                  <p className="mt-3 text-[13px] text-warn">{startError}</p>
                )}

                <div className="mt-5">
                  <button
                    type="button"
                    disabled={!effectiveSkill || startSession.isPending}
                    onClick={handleStartPractice}
                    className="inline-flex h-[42px] items-center rounded-full bg-ink px-6 text-[13px] font-medium text-white transition hover:bg-black disabled:cursor-not-allowed disabled:bg-ink/40"
                  >
                    {startSession.isPending && !pendingStart
                      ? "Đang tạo phiên..."
                      : "Bắt đầu luyện tập"}
                  </button>
                </div>
              </section>

              {/* Cột phải: Bài tập theo từng bài học */}
              <LessonExercisesTreePanel
                key={courseDetail.data.id}
                course={courseDetail.data}
                currentSession={currentSession.data}
                starting={startSession.isPending}
                collapsed={treeCollapsed}
                onToggleCollapse={toggleTree}
                onContinueSession={(sessionId) => navigate(`/luyen-tap/${sessionId}`)}
                onStartLesson={(lessonId) =>
                  requestStart({
                    course_id: selectedCourse.id,
                    mode: "lesson_exercise",
                    lesson_id: lessonId,
                  })
                }
              />
            </div>
          )}
        </>
      )}

      <OpenSessionDialog
        open={pendingStart !== null}
        currentSession={currentSession.data ?? null}
        course={courseDetail.data}
        pending={startSession.isPending}
        error={pendingStart ? startError : null}
        onContinueExisting={() => {
          if (currentSession.data) {
            setPendingStart(null);
            navigate(`/luyen-tap/${currentSession.data.id}`);
          }
        }}
        onAbandonAndStart={() => {
          if (pendingStart) {
            void launchSession(pendingStart);
          }
        }}
        onClose={() => {
          setPendingStart(null);
          setStartError(null);
        }}
      />
    </div>
  );
}
