import { useMemo, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { useCourse, useCourses } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { useMastery } from "../api/insights";
import {
  useAbandonCurrentSession,
  useCurrentSession,
  useStartSession,
} from "../api/practice";
import type { CourseDetailOut, MasteryLevel, SessionOut, StartSessionIn } from "../api/types";
import { TreeLeafItem, TreeUnitBranch } from "../components/CourseTree";
import { IconArrowRight, IconBook, IconPanelToggle, IconPractice } from "../components/Icons";
import { LiquidCourseDock } from "../components/InsightPage";
import { LiquidSegmentedTabs } from "../components/LiquidTabs";
import { OpenSessionDialog } from "../components/PracticeDialogs";
import { describeSession } from "../components/practiceMeta";
import { usePanelCollapsed } from "../hooks/usePanelCollapsed";

const DIFFICULTIES: { value: "all" | "1" | "2" | "3"; num: 1 | 2 | 3 | null; label: string }[] = [
  { value: "all", num: null, label: "Tất cả" },
  { value: "1", num: 1, label: "Cơ bản" },
  { value: "2", num: 2, label: "Trung bình" },
  { value: "3", num: 3, label: "Nâng cao" },
];

const SIZES = ["5", "10", "15", "20"] as const;

const LEVEL_CHIP: Record<MasteryLevel, { label: string; className: string }> = {
  attempted: { label: "Mới làm", className: "bg-[#FCF1EB] text-warn" },
  familiar: { label: "Làm quen", className: "bg-sky-soft text-sky" },
  proficient: { label: "Khá", className: "bg-brand-soft text-brand-ink" },
  mastered: { label: "Thành thạo", className: "bg-[#E8F4EF] text-ok" },
  not_started: { label: "Chưa học", className: "bg-white/80 text-muted" },
};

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
    <section className="liquid-glass-banner rounded-[22px] px-5 py-4">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2.5">
            <span className="eyebrow rounded-full bg-white/90 px-2.5 py-1 text-[10px] font-semibold text-brand-ink">
              Đang làm dở
            </span>
            <p className="truncate text-[15px] font-semibold text-ink">{info.title}</p>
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
                {abandoning ? "Đang bỏ…" : "Xác nhận bỏ phiên"}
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
            className="liquid-glass-thumb inline-flex h-[38px] items-center gap-1.5 rounded-full px-5 text-[13px] font-semibold text-white transition hover:brightness-105"
          >
            Làm tiếp <IconArrowRight size={14} />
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
  const isUnitOpen = (unitId: number, idx: number) => unitOverrides[unitId] ?? idx === 0;
  const allOpen = unitsWithExercises.every((u, idx) => isUnitOpen(u.id, idx));
  const totalLessons = unitsWithExercises.reduce((sum, u) => sum + u.lessons.length, 0);

  const toggleAll = () => {
    const next = !allOpen;
    const map: Record<number, boolean> = {};
    for (const u of unitsWithExercises) map[u.id] = next;
    setUnitOverrides(map);
  };

  if (collapsed) {
    return (
      <section className="liquid-glass-card min-w-0 rounded-[24px] xl:sticky xl:top-6">
        <div className="hidden flex-col items-center gap-4 px-2 py-5 xl:flex">
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={false}
            aria-label="Mở mục lục bài tập"
            title="Mở mục lục bài tập"
            className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-white/80 hover:text-ink"
          >
            <IconPanelToggle side="right" size={18} />
          </button>
          <button
            type="button"
            onClick={onToggleCollapse}
            title={`Bài tập theo bài học (${totalLessons} bài)`}
            className="flex flex-col items-center gap-1.5 rounded-[14px] px-1.5 py-2.5 text-brand-ink transition hover:bg-brand-soft/80"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-brand-soft">
              <IconBook size={17} />
            </span>
            <span className="text-[11px] font-semibold text-muted">{totalLessons} bài</span>
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 px-4 py-3.5 xl:hidden">
          <div className="min-w-0">
            <p className="text-[15px] font-semibold text-ink">Bài tập theo bài học</p>
            <p className="text-[12px] text-muted">
              {course.title} · {totalLessons} bài
            </p>
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            className="liquid-glass-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-ink"
          >
            <IconPanelToggle side="right" size={16} />
            Mở
          </button>
        </div>
      </section>
    );
  }

  return (
    <section className="liquid-glass-card min-w-0 rounded-[24px] p-5 sm:p-6">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-[18px] font-semibold text-ink">Bài tập theo bài học</h2>
          <p className="mt-1 text-[12.5px] text-muted">
            Gắn trực tiếp với từng bài giảng của khóa.
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleCollapse}
          aria-expanded={true}
          aria-label="Thu gọn mục lục bài học"
          title="Thu gọn mục lục bài học"
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-white/80 hover:text-ink"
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
          <div className="liquid-glass-surface flex items-center justify-between gap-2 rounded-[14px] px-3.5 py-2.5">
            <span className="flex min-w-0 items-center gap-2">
              <IconBook size={15} className="shrink-0 text-brand-ink" />
              <span className="truncate text-[13px] font-semibold text-ink">{course.title}</span>
            </span>
            {unitsWithExercises.length > 1 && (
              <button
                type="button"
                onClick={toggleAll}
                className="shrink-0 text-[11.5px] font-semibold text-brand-ink hover:underline"
              >
                {allOpen ? "Thu gọn" : "Mở hết"}
              </button>
            )}
          </div>

          <div className="ml-2.5 mt-3 space-y-2.5 border-l-2 border-brand/20 pl-4">
            {unitsWithExercises.map((unit, idx) => (
              <TreeUnitBranch
                key={unit.id}
                position={unit.position}
                title={unit.title}
                countLabel={`${unit.lessons.length} bài`}
                withConnector
                open={isUnitOpen(unit.id, idx)}
                onToggle={() =>
                  setUnitOverrides((prev) => ({
                    ...prev,
                    [unit.id]: !isUnitOpen(unit.id, idx),
                  }))
                }
              >
                {unit.lessons.map((lesson) => {
                  const isCurrentLesson =
                    currentSession?.mode === "lesson_exercise" &&
                    currentSession.lesson_id === lesson.id;

                  return (
                    <TreeLeafItem key={lesson.id}>
                      <div className="liquid-glass-surface rounded-[14px] px-3.5 py-3">
                        <p className="text-[13.5px] font-semibold leading-snug text-ink">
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
                              className="h-[30px] shrink-0 rounded-full bg-brand-soft px-3 text-[12px] font-semibold text-brand-ink transition hover:brightness-95"
                            >
                              Làm tiếp
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={starting}
                              onClick={() => onStartLesson(lesson.id)}
                              className="liquid-glass-pill h-[30px] shrink-0 rounded-full px-3 text-[12px] font-semibold text-ink transition hover:text-brand-ink disabled:opacity-50"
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

/** Trang trung tâm Luyện tập phong cách Liquid Glass: lưới kỹ năng có mức nắm vững + cây bài tập. */
export function PracticePage() {
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const courses = useCourses();
  const list = courses.data ?? [];
  const selectedCourse = list.find((c) => String(c.id) === params.get("khoa")) ?? list[0];
  const courseId = selectedCourse?.id;

  const courseDetail = useCourse(courseId);
  const mastery = useMastery(courseId);
  const currentSession = useCurrentSession(courseId);
  const startSession = useStartSession();
  const abandonCurrent = useAbandonCurrentSession(courseId);

  const [pickedSkillId, setPickedSkillId] = useState<number | null>(
    () => Number(params.get("ky-nang")) || null
  );
  const [difficultyKey, setDifficultyKey] = useState<"all" | "1" | "2" | "3">("all");
  const [sizeKey, setSizeKey] = useState<(typeof SIZES)[number]>("5");
  const [pendingStart, setPendingStart] = useState<StartSessionIn | null>(null);
  const [startError, setStartError] = useState<string | null>(null);
  const [treeCollapsed, toggleTree] = usePanelCollapsed("luma_practice_tree_collapsed");

  const difficulty = DIFFICULTIES.find((d) => d.value === difficultyKey)?.num ?? null;
  const size = Number(sizeKey);

  const skills = courseDetail.data?.skills ?? [];
  const masteryMap = useMemo(
    () => new Map((mastery.data?.skills ?? []).map((s) => [s.skill_id, s])),
    [mastery.data?.skills]
  );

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
    if (!courseId || !effectiveSkill) return;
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
      <div className="space-y-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">Luyện tập</h1>
          <p className="mt-1 text-[13px] text-muted">
            Chọn kỹ năng cần củng cố (kèm mức nắm vững hiện tại) hoặc làm bài tập theo từng bài giảng.
          </p>
        </div>
        {list.length > 1 && (
          <LiquidCourseDock
            courses={list}
            selectedId={courseId}
            onSelect={(id) => {
              setStartError(null);
              setParams({ khoa: String(id) }, { replace: true });
            }}
          />
        )}
      </div>

      {courses.isPending && <div className="h-60 animate-pulse rounded-[24px] bg-white/80" />}
      {!courses.isPending && list.length === 0 && (
        <section className="liquid-glass-card rounded-[24px] px-6 py-10 text-center text-[14px] text-muted">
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
            <div className="h-72 animate-pulse rounded-[24px] bg-white/80" />
          )}
          {courseDetail.error && (
            <section className="liquid-glass-card rounded-[24px] px-6 py-8 text-center text-[14px] text-muted">
              {extractApiErrorMessage(courseDetail.error, "Không tải được thông tin khóa học.")}
            </section>
          )}

          {courseDetail.data && (
            <div
              className={`grid gap-6 ${
                treeCollapsed
                  ? "xl:grid-cols-[minmax(0,1fr)_72px]"
                  : "xl:grid-cols-[minmax(0,1fr)_370px]"
              }`}
            >
              {/* Cột trái: Luyện theo kỹ năng */}
              <section className="liquid-glass-card min-w-0 rounded-[24px] p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h2 className="text-[19px] font-semibold text-ink">Luyện theo kỹ năng</h2>
                    <p className="mt-1 text-[12.5px] text-muted">
                      Hệ thống tự ưu tiên câu chưa làm và câu từng làm sai.
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-soft px-3 py-1 text-[11.5px] font-semibold text-brand-ink">
                    {skills.filter((s) => s.practice_question_count > 0).length} kỹ năng sẵn sàng
                  </span>
                </div>

                {skills.length === 0 ? (
                  <p className="mt-5 text-[13px] text-muted">Khóa học chưa có danh mục kỹ năng.</p>
                ) : (
                  <div
                    className="mt-5 grid gap-3 sm:grid-cols-2"
                    role="radiogroup"
                    aria-label="Chọn kỹ năng"
                  >
                    {skills.map((skill) => {
                      const disabled = skill.practice_question_count === 0;
                      const active = effectiveSkill?.id === skill.id;
                      const assess = masteryMap.get(skill.id);
                      const levelChip = assess ? LEVEL_CHIP[assess.level] : null;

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
                          className={`flex flex-col justify-between rounded-[18px] border p-4 text-left transition ${
                            disabled
                              ? "cursor-not-allowed border-line/60 bg-white/40 opacity-55"
                              : active
                                ? "border-brand bg-brand-soft/85 shadow-[0_10px_24px_-12px_rgb(117_97_231/0.45)]"
                                : "liquid-glass-surface hover:border-brand/45"
                          }`}
                        >
                          <div>
                            <div className="flex items-start justify-between gap-2">
                              <p className="text-[14.5px] font-semibold leading-snug text-ink">
                                {skill.name}
                              </p>
                              {levelChip && (
                                <span
                                  className={`shrink-0 rounded-full px-2 py-0.5 text-[10.5px] font-semibold ${levelChip.className}`}
                                >
                                  {levelChip.label}
                                </span>
                              )}
                            </div>
                            {skill.description && (
                              <p className="mt-1.5 line-clamp-2 text-[12px] leading-relaxed text-muted">
                                {skill.description}
                              </p>
                            )}
                          </div>
                          <div className="mt-3 flex items-center justify-between gap-2 pt-1 text-[11.5px]">
                            <span className="inline-flex items-center gap-1 font-medium text-ink-2">
                              <IconPractice size={13} className="text-brand-ink" />
                              {skill.practice_question_count} câu luyện tập
                            </span>
                            {active && (
                              <span className="font-semibold text-brand-ink">Đang chọn ✓</span>
                            )}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Thanh cấu hình phiên Liquid Glass gọn gàng */}
                <div className="liquid-glass-surface mt-5 rounded-[20px] p-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div className="flex flex-wrap items-center gap-x-5 gap-y-3">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12px] font-semibold text-muted">Độ khó</span>
                        <LiquidSegmentedTabs
                          ariaLabel="Chọn độ khó"
                          size="sm"
                          value={difficultyKey}
                          onChange={(v) => {
                            setStartError(null);
                            setDifficultyKey(v);
                          }}
                          items={DIFFICULTIES.map((d) => ({ value: d.value, label: d.label }))}
                        />
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[12px] font-semibold text-muted">Số câu</span>
                        <LiquidSegmentedTabs
                          ariaLabel="Chọn số câu"
                          size="sm"
                          value={sizeKey}
                          onChange={(v) => {
                            setStartError(null);
                            setSizeKey(v);
                          }}
                          items={SIZES.map((n) => ({ value: n, label: `${n} câu` }))}
                        />
                      </div>
                    </div>

                    <button
                      type="button"
                      disabled={!effectiveSkill || startSession.isPending}
                      onClick={handleStartPractice}
                      className="liquid-glass-thumb inline-flex h-[42px] items-center gap-2 rounded-full px-6 text-[13px] font-semibold text-white transition hover:brightness-105 disabled:cursor-not-allowed disabled:opacity-45"
                    >
                      {startSession.isPending && !pendingStart
                        ? "Đang tạo phiên…"
                        : "Bắt đầu luyện tập"}
                      <IconArrowRight size={15} />
                    </button>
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
