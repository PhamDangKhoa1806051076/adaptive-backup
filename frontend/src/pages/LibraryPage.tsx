import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useCourseDetails } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getCurrentSession, useStartSession } from "../api/practice";
import type { CourseDetailOut, SessionOut } from "../api/types";
import { TreeLeafItem, TreeUnitBranch } from "../components/CourseTree";
import {
  IconBook,
  IconChevronDown,
  IconChevronRight,
  IconPlay,
  IconPractice,
} from "../components/Icons";
import { OpenSessionDialog } from "../components/PracticeDialogs";

interface PendingLessonStart {
  course: CourseDetailOut;
  lessonId: number;
  currentSession: SessionOut;
}

function CourseTreeCard({
  course,
  busyLessonId,
  onStartExercise,
  defaultOpen = true,
}: {
  course: CourseDetailOut;
  busyLessonId: number | null;
  onStartExercise: (course: CourseDetailOut, lessonId: number) => void;
  defaultOpen?: boolean;
}) {
  const [courseOpen, setCourseOpen] = useState(defaultOpen);
  const [unitOverrides, setUnitOverrides] = useState<Record<number, boolean>>({});

  const isUnitOpen = (unitId: number) => unitOverrides[unitId] ?? true;
  const allUnitsOpen = course.units.every((u) => isUnitOpen(u.id));

  const toggleAllUnits = () => {
    const next = !allUnitsOpen;
    const map: Record<number, boolean> = {};
    for (const u of course.units) {
      map[u.id] = next;
    }
    setUnitOverrides(map);
  };

  return (
    <section className="rounded-[22px] bg-white px-5 py-5 sm:px-6 sm:py-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <button
          type="button"
          aria-expanded={courseOpen}
          onClick={() => setCourseOpen((v) => !v)}
          className="flex min-w-0 flex-1 items-start gap-3 text-left"
        >
          <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-brand-soft text-brand-ink">
            {courseOpen ? <IconChevronDown size={16} /> : <IconChevronRight size={16} />}
          </span>
          <span className="min-w-0">
            <span className="block text-[18px] font-medium leading-snug text-ink sm:text-[20px]">
              {course.title}
            </span>
            <span className="mt-1 block text-[12px] text-muted">
              {course.unit_count} chương · {course.lesson_count} bài · {course.question_count} câu hỏi
            </span>
          </span>
        </button>

        {courseOpen && course.units.length > 1 && (
          <button
            type="button"
            onClick={toggleAllUnits}
            className="h-[32px] shrink-0 rounded-full bg-page px-3 text-[12px] text-muted hover:bg-brand-soft hover:text-brand-ink"
          >
            {allUnitsOpen ? "Thu gọn chương" : "Mở hết chương"}
          </button>
        )}
      </div>

      {courseOpen && course.description && (
        <p className="mt-2.5 max-w-[760px] pl-11 text-[13px] leading-relaxed text-muted">
          {course.description}
        </p>
      )}

      {courseOpen && (
        <div className="ml-4 mt-5 space-y-4 border-l border-line pl-4 sm:pl-6">
          {course.units.map((unit) => (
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
              {unit.lessons.map((lesson) => (
                <TreeLeafItem key={lesson.id}>
                  <div className="rounded-[14px] border border-line bg-white px-3.5 py-3 transition hover:border-brand/40">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <Link
                        to={`/bai-hoc/${lesson.id}`}
                        className="flex min-w-0 flex-1 items-center gap-3"
                      >
                        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-soft text-brand-ink">
                          {lesson.has_video ? <IconPlay size={13} /> : <IconBook size={15} />}
                        </span>
                        <span className="min-w-0">
                          <span className="block text-[14px] font-medium leading-snug text-ink">
                            {lesson.title}
                          </span>
                          <span className="block text-[12px] text-muted">
                            {lesson.est_minutes} phút · {lesson.has_video ? "Video bài giảng" : "Bài đọc"}
                          </span>
                        </span>
                      </Link>
                      <Link
                        to={`/bai-hoc/${lesson.id}`}
                        className="inline-flex h-[32px] shrink-0 items-center rounded-full border border-field bg-white px-3.5 text-[12px] font-medium text-ink hover:bg-page"
                      >
                        Xem bài
                      </Link>
                    </div>

                    {lesson.exercise_count > 0 && (
                      <div className="ml-4 mt-2.5 flex flex-wrap items-center justify-between gap-2 border-l border-line pl-3.5">
                        <span className="inline-flex items-center gap-2 text-[12.5px] text-ink-2">
                          <IconPractice size={14} className="shrink-0 text-brand-ink" />
                          Bài tập củng cố · {lesson.exercise_count} câu
                        </span>
                        <button
                          type="button"
                          disabled={busyLessonId === lesson.id}
                          onClick={() => onStartExercise(course, lesson.id)}
                          className="inline-flex h-[30px] shrink-0 items-center rounded-full bg-brand-soft px-3 text-[12px] font-medium text-brand-ink hover:brightness-95 disabled:opacity-50"
                        >
                          {busyLessonId === lesson.id ? "Đang mở..." : "Làm bài tập"}
                        </button>
                      </div>
                    )}
                  </div>
                </TreeLeafItem>
              ))}
            </TreeUnitBranch>
          ))}
        </div>
      )}
    </section>
  );
}

/** Trang Thư viện học liệu: mục lục khóa học dạng sơ đồ cây Khóa → Chương → Bài học & Bài tập. */
export function LibraryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: courses, isPending, error } = useCourseDetails();
  const startSession = useStartSession();
  // ?khoa=<id> (từ trang Định hướng): đưa khóa đó lên đầu và mở sẵn, các khóa khác thu gọn
  const [params] = useSearchParams();
  const focusId = Number(params.get("khoa")) || null;
  const focused = courses.find((c) => c.id === focusId);
  const ordered = focused ? [focused, ...courses.filter((c) => c !== focused)] : courses;

  const [busyLessonId, setBusyLessonId] = useState<number | null>(null);
  const [pendingStart, setPendingStart] = useState<PendingLessonStart | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const launchExercise = async (courseId: number, lessonId: number) => {
    setActionError(null);
    setBusyLessonId(lessonId);
    try {
      const s = await startSession.mutateAsync({
        course_id: courseId,
        mode: "lesson_exercise",
        lesson_id: lessonId,
      });
      setPendingStart(null);
      navigate(`/luyen-tap/${s.id}`);
    } catch (err) {
      setActionError(extractApiErrorMessage(err, "Không mở được bài tập."));
    } finally {
      setBusyLessonId(null);
    }
  };

  const handleStartExercise = async (course: CourseDetailOut, lessonId: number) => {
    setActionError(null);
    setBusyLessonId(lessonId);
    try {
      const current = await queryClient.fetchQuery({
        queryKey: ["practice-current", course.id],
        queryFn: () => getCurrentSession(course.id),
        staleTime: 5_000,
      });
      if (current?.mode === "lesson_exercise" && current.lesson_id === lessonId) {
        setBusyLessonId(null);
        navigate(`/luyen-tap/${current.id}`);
        return;
      }
      if (current) {
        setBusyLessonId(null);
        setPendingStart({ course, lessonId, currentSession: current });
        return;
      }
    } catch {
      // Nếu kiểm tra phiên mở gặp lỗi, để bước mở phiên xử lý và hiện thông báo nếu có
    }
    await launchExercise(course.id, lessonId);
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-[24px] font-medium text-ink">Thư viện học liệu</h1>
        <p className="mt-1 text-[13px] text-muted">
          Mục lục từng khóa học: chương, bài giảng và bài tập đi kèm.
        </p>
      </div>

      {actionError && !pendingStart && (
        <p className="rounded-[16px] bg-[#FCF1EB] px-4 py-3 text-[13px] text-warn">
          {actionError}
        </p>
      )}

      {isPending && <div className="h-40 animate-pulse rounded-[22px] bg-white" />}
      {!isPending && error && (
        <p className="rounded-[22px] bg-white px-6 py-8 text-center text-[14px] text-muted">
          Không tải được học liệu.
        </p>
      )}

      {ordered.map((course) => (
        <CourseTreeCard
          key={`${course.id}-${focused?.id ?? "all"}`}
          course={course}
          defaultOpen={!focused || course === focused}
          busyLessonId={busyLessonId}
          onStartExercise={(c, lid) => void handleStartExercise(c, lid)}
        />
      ))}

      <OpenSessionDialog
        open={pendingStart !== null}
        currentSession={pendingStart?.currentSession ?? null}
        course={pendingStart?.course}
        pending={startSession.isPending}
        error={pendingStart ? actionError : null}
        onContinueExisting={() => {
          if (pendingStart) {
            const targetId = pendingStart.currentSession.id;
            setPendingStart(null);
            navigate(`/luyen-tap/${targetId}`);
          }
        }}
        onAbandonAndStart={() => {
          if (pendingStart) {
            void launchExercise(pendingStart.course.id, pendingStart.lessonId);
          }
        }}
        onClose={() => {
          setPendingStart(null);
          setActionError(null);
        }}
      />
    </div>
  );
}
