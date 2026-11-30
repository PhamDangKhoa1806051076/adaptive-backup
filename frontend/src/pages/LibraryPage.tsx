import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useCourseDetails } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { getCurrentSession, useStartSession } from "../api/practice";
import { useTrackMatrix } from "../api/track";
import type { CourseDetailOut, SessionOut, TrackNode } from "../api/types";
import { TreeLeafItem, TreeUnitBranch } from "../components/CourseTree";
import {
  IconArrowRight,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconChevronRight,
  IconPlay,
  IconPractice,
  IconSearch,
} from "../components/Icons";
import { LiquidSegmentedTabs } from "../components/LiquidTabs";
import { OpenSessionDialog } from "../components/PracticeDialogs";
import { RING_LABEL, RING_STYLE } from "../components/trackMeta";
import { useLearnerOverview, type CourseOverview } from "../hooks/useLearnerOverview";

type CatalogFilter = "all" | "track" | "active" | "video";

interface PendingLessonStart {
  course: CourseDetailOut;
  lessonId: number;
  currentSession: SessionOut;
}

function CourseCatalogCard({
  course,
  overview,
  trackNode,
  busyLessonId,
  defaultOpen,
  onStartExercise,
}: {
  course: CourseDetailOut;
  overview?: CourseOverview;
  trackNode?: TrackNode;
  busyLessonId: number | null;
  defaultOpen: boolean;
  onStartExercise: (course: CourseDetailOut, lessonId: number) => void;
}) {
  const [syllabusOpen, setSyllabusOpen] = useState(defaultOpen);
  const [unitOverrides, setUnitOverrides] = useState<Record<number, boolean>>({});

  const completedCodes = useMemo(() => {
    const set = new Set<string>();
    for (const l of overview?.profile?.lessons ?? []) {
      if (l.state === "completed") set.add(l.lesson);
    }
    return set;
  }, [overview?.profile?.lessons]);

  const flatLessons = useMemo(
    () => course.units.flatMap((u) => u.lessons),
    [course.units]
  );
  const doneCount = flatLessons.filter((l) => completedCodes.has(l.code)).length;
  const progressPct = flatLessons.length > 0 ? Math.round((doneCount / flatLessons.length) * 100) : 0;
  const nextLesson =
    flatLessons.find((l) => !completedCodes.has(l.code)) ?? flatLessons[0] ?? null;
  const hasVideo = flatLessons.some((l) => l.has_video);

  const isUnitOpen = (unitId: number, idx: number) => unitOverrides[unitId] ?? idx === 0;
  const allUnitsOpen = course.units.every((u, idx) => isUnitOpen(u.id, idx));

  const toggleAllUnits = () => {
    const next = !allUnitsOpen;
    const map: Record<number, boolean> = {};
    for (const u of course.units) map[u.id] = next;
    setUnitOverrides(map);
  };

  return (
    <section
      className={`liquid-glass-card rounded-[24px] p-5 transition sm:p-6 ${
        defaultOpen ? "ring-1 ring-brand/25" : ""
      }`}
    >
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            {trackNode && (
              <>
                <span className="rounded-full bg-ink px-2.5 py-0.5 text-[11px] font-semibold text-white">
                  {trackNode.subject_code}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[11px] font-medium ${RING_STYLE[trackNode.ring].chip}`}
                >
                  {RING_LABEL[trackNode.ring]}
                </span>
              </>
            )}
            <span className="rounded-full bg-white/80 px-2.5 py-0.5 text-[11px] font-medium text-muted">
              {hasVideo ? "Video + Bài giảng" : "Bài giảng tương tác"}
            </span>
          </div>

          <h2 className="mt-2.5 text-[19px] font-semibold leading-snug text-ink sm:text-[20px]">
            {course.title}
          </h2>
          {course.description && (
            <p className="mt-1.5 line-clamp-2 max-w-[740px] text-[13px] leading-relaxed text-muted">
              {course.description}
            </p>
          )}

          {/* Thẻ thông số + thanh tiến độ trực quan */}
          <div className="mt-3.5 flex flex-wrap items-center gap-x-4 gap-y-2 text-[12px] text-ink-2">
            <span className="inline-flex items-center gap-1.5">
              <IconBook size={14} className="text-brand-ink" />
              <strong>{course.unit_count}</strong> chương · <strong>{course.lesson_count}</strong> bài
            </span>
            <span className="inline-flex items-center gap-1.5">
              <IconPractice size={14} className="text-sky" />
              <strong>{course.question_count}</strong> câu hỏi
            </span>
            <span className="inline-flex items-center gap-1.5">
              <strong className={progressPct >= 100 ? "text-ok" : "text-brand-ink"}>
                {doneCount}/{flatLessons.length}
              </strong>
              bài đã xong ({progressPct}%)
            </span>
          </div>

          <div className="mt-2.5 h-[6px] max-w-[380px] overflow-hidden rounded-full bg-track">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                progressPct >= 100 ? "bg-ok" : "bg-brand"
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
        </div>

        {/* Cụm hành động chính chuẩn LMS */}
        <div className="flex flex-wrap items-center gap-2 sm:flex-col sm:items-end">
          {nextLesson && (
            <Link
              to={`/bai-hoc/${nextLesson.id}`}
              className="liquid-glass-thumb inline-flex h-[40px] items-center gap-2 rounded-full px-5 text-[13px] font-semibold text-white transition hover:brightness-105"
            >
              {doneCount > 0 ? "Vào học tiếp" : "Bắt đầu học"}
              <IconArrowRight size={14} />
            </Link>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-expanded={syllabusOpen}
              onClick={() => setSyllabusOpen((v) => !v)}
              className="liquid-glass-pill inline-flex h-[34px] items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-ink transition hover:text-brand-ink"
            >
              {syllabusOpen ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
              {syllabusOpen ? "Thu gọn giáo trình" : `Xem giáo trình (${course.lesson_count} bài)`}
            </button>
            <Link
              to={`/lo-trinh?khoa=${course.id}`}
              className="liquid-glass-pill inline-flex h-[34px] items-center rounded-full px-3.5 text-[12px] font-medium text-muted transition hover:text-brand-ink"
            >
              Lộ trình tuần
            </Link>
          </div>
        </div>
      </div>

      {/* Sơ đồ cây Chương -> Bài học & Bài tập (mở khi cần, không đổ dài mặc định) */}
      {syllabusOpen && (
        <div className="mt-5 border-t border-line/80 pt-4">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
            <p className="eyebrow text-[10.5px] text-muted">Cấu trúc chương &amp; bài học</p>
            {course.units.length > 1 && (
              <button
                type="button"
                onClick={toggleAllUnits}
                className="text-[12px] font-medium text-brand-ink hover:underline"
              >
                {allUnitsOpen ? "Thu gọn các chương" : "Mở tất cả chương"}
              </button>
            )}
          </div>

          <div className="ml-2 space-y-3 border-l-2 border-brand/20 pl-4 sm:ml-3 sm:pl-6">
            {course.units.map((unit, uIdx) => {
              const unitDone = unit.lessons.filter((l) => completedCodes.has(l.code)).length;
              return (
                <TreeUnitBranch
                  key={unit.id}
                  position={unit.position}
                  title={unit.title}
                  countLabel={`${unitDone}/${unit.lessons.length} bài`}
                  withConnector
                  open={isUnitOpen(unit.id, uIdx)}
                  onToggle={() =>
                    setUnitOverrides((prev) => ({
                      ...prev,
                      [unit.id]: !isUnitOpen(unit.id, uIdx),
                    }))
                  }
                >
                  {unit.lessons.map((lesson) => {
                    const done = completedCodes.has(lesson.code);
                    return (
                      <TreeLeafItem key={lesson.id}>
                        <div className="liquid-glass-surface rounded-[16px] px-3.5 py-3 transition hover:border-brand/35">
                          <div className="flex flex-wrap items-center justify-between gap-3">
                            <Link
                              to={`/bai-hoc/${lesson.id}`}
                              className="flex min-w-0 flex-1 items-center gap-3"
                            >
                              <span
                                className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${
                                  done
                                    ? "bg-[#E8F4EF] text-ok"
                                    : "bg-brand-soft text-brand-ink"
                                }`}
                              >
                                {done ? (
                                  <IconCheck size={15} />
                                ) : lesson.has_video ? (
                                  <IconPlay size={13} />
                                ) : (
                                  <IconBook size={15} />
                                )}
                              </span>
                              <span className="min-w-0">
                                <span className="block text-[14px] font-semibold leading-snug text-ink">
                                  {lesson.title}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-1.5 text-[12px] text-muted">
                                  <span>{lesson.est_minutes} phút</span>
                                  <span>·</span>
                                  <span>{lesson.has_video ? "Video bài giảng" : "Bài đọc"}</span>
                                  {done && (
                                    <span className="font-medium text-ok">· Đã hoàn thành</span>
                                  )}
                                </span>
                              </span>
                            </Link>

                            <div className="flex flex-wrap items-center gap-2">
                              {lesson.exercise_count > 0 && (
                                <button
                                  type="button"
                                  disabled={busyLessonId === lesson.id}
                                  onClick={() => onStartExercise(course, lesson.id)}
                                  className="inline-flex h-[32px] shrink-0 items-center gap-1.5 rounded-full bg-brand-soft px-3 text-[12px] font-semibold text-brand-ink transition hover:bg-brand hover:text-white disabled:opacity-50"
                                >
                                  <IconPractice size={13} />
                                  {busyLessonId === lesson.id
                                    ? "Đang mở…"
                                    : `Bài tập (${lesson.exercise_count})`}
                                </button>
                              )}
                              <Link
                                to={`/bai-hoc/${lesson.id}`}
                                className="inline-flex h-[32px] shrink-0 items-center rounded-full bg-ink px-3.5 text-[12px] font-medium text-white transition hover:bg-black"
                              >
                                Vào bài học
                              </Link>
                            </div>
                          </div>
                        </div>
                      </TreeLeafItem>
                    );
                  })}
                </TreeUnitBranch>
              );
            })}
          </div>
        </div>
      )}
    </section>
  );
}

/** Trang Thư viện học liệu chuẩn LMS: tìm kiếm + bộ lọc Liquid Glass + thẻ khóa học gọn có tiến độ. */
export function LibraryPage() {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { data: courses, isPending, error } = useCourseDetails();
  const overview = useLearnerOverview(courses);
  const track = useTrackMatrix();
  const startSession = useStartSession();

  const [params] = useSearchParams();
  const focusId = Number(params.get("khoa")) || null;
  const [filter, setFilter] = useState<CatalogFilter>("all");
  const [search, setSearch] = useState("");
  const [busyLessonId, setBusyLessonId] = useState<number | null>(null);
  const [pendingStart, setPendingStart] = useState<PendingLessonStart | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const overviewByCourse = useMemo(
    () => new Map(overview.items.map((it) => [it.course.id, it])),
    [overview.items]
  );

  const trackNodeByCourse = useMemo(
    () => new Map((track.data?.nodes ?? []).map((n) => [n.course_id, n])),
    [track.data?.nodes]
  );

  const filtered = useMemo(() => {
    const q = search.trim().toLocaleLowerCase("vi");
    const focused = courses.find((c) => c.id === focusId);
    const ordered = focused ? [focused, ...courses.filter((c) => c !== focused)] : courses;

    return ordered.filter((c) => {
      if (filter === "track") {
        const tn = trackNodeByCourse.get(c.id);
        if (!tn || (tn.ring !== "near" && tn.ring !== "mid")) return false;
      } else if (filter === "active") {
        const ov = overviewByCourse.get(c.id);
        if (!ov || (ov.completedLessons === 0 && ov.submittedSessions === 0)) return false;
      } else if (filter === "video") {
        const hasVid = c.units.some((u) => u.lessons.some((l) => l.has_video));
        if (!hasVid) return false;
      }
      if (!q) return true;
      const tn = trackNodeByCourse.get(c.id);
      const hay = [
        c.title,
        c.code,
        tn?.subject_code ?? "",
        ...c.units.map((u) => u.title),
        ...c.units.flatMap((u) => u.lessons.map((l) => l.title)),
      ]
        .join(" ")
        .toLocaleLowerCase("vi");
      return hay.includes(q);
    });
  }, [courses, focusId, filter, search, trackNodeByCourse, overviewByCourse]);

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
      // Nếu lỗi kiểm tra phiên mở, vẫn thử tạo phiên mới
    }
    await launchExercise(course.id, lessonId);
  };

  const trackPriorityCount = courses.filter((c) => {
    const tn = trackNodeByCourse.get(c.id);
    return tn && (tn.ring === "near" || tn.ring === "mid");
  }).length;
  const activeCount = courses.filter((c) => {
    const ov = overviewByCourse.get(c.id);
    return ov && (ov.completedLessons > 0 || ov.submittedSessions > 0);
  }).length;
  const videoCount = courses.filter((c) =>
    c.units.some((u) => u.lessons.some((l) => l.has_video))
  ).length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-[-0.01em] text-ink">
            Thư viện học liệu
          </h1>
          <p className="mt-1 text-[13px] text-muted">
            Chọn môn học để vào phòng học LMS ngay hoặc mở giáo trình từng chương khi cần.
          </p>
        </div>
        {track.data?.has_selected_track && (
          <Link
            to="/dinh-huong"
            className="liquid-glass-pill inline-flex h-[36px] items-center gap-2 rounded-full px-4 text-[12.5px] font-medium text-brand-ink transition hover:bg-brand-soft"
          >
            Định hướng: {track.data.track.title}
            <IconArrowRight size={13} />
          </Link>
        )}
      </div>

      {/* Thanh bộ lọc Liquid Glass + tìm nhanh */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LiquidSegmentedTabs
          ariaLabel="Lọc khóa học"
          value={filter}
          onChange={setFilter}
          items={[
            { value: "all", label: "Tất cả", badge: courses.length },
            { value: "track", label: "Ưu tiên định hướng", badge: trackPriorityCount },
            { value: "active", label: "Đang học", badge: activeCount },
            { value: "video", label: "Có video", badge: videoCount },
          ]}
        />
        <div className="relative w-full sm:w-[270px]">
          <IconSearch
            size={16}
            className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
          />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Lọc môn, mã môn hoặc bài học…"
            aria-label="Lọc khóa học"
            className="liquid-glass-input h-[40px] w-full rounded-full pl-9 pr-4 text-[13px] text-ink placeholder:text-faint"
          />
        </div>
      </div>

      {actionError && !pendingStart && (
        <p className="rounded-[16px] bg-[#FCF1EB] px-4 py-3 text-[13px] text-warn">
          {actionError}
        </p>
      )}

      {isPending && (
        <div className="space-y-4">
          <div className="h-44 animate-pulse rounded-[24px] bg-white/80" />
          <div className="h-44 animate-pulse rounded-[24px] bg-white/80" />
        </div>
      )}
      {!isPending && error && (
        <section className="liquid-glass-card rounded-[24px] px-6 py-10 text-center text-[14px] text-muted">
          Không tải được học liệu.
        </section>
      )}

      {!isPending && !error && filtered.length === 0 && (
        <section className="liquid-glass-card rounded-[24px] px-6 py-10 text-center text-[14px] text-muted">
          Không có khóa học nào khớp bộ lọc hiện tại.
        </section>
      )}

      {!isPending && !error && filtered.length > 0 && (
        <div className="space-y-4">
          {filtered.map((course, idx) => (
            <CourseCatalogCard
              key={`${course.id}-${focusId ?? "all"}`}
              course={course}
              overview={overviewByCourse.get(course.id)}
              trackNode={trackNodeByCourse.get(course.id)}
              defaultOpen={focusId ? course.id === focusId : idx === 0}
              busyLessonId={busyLessonId}
              onStartExercise={(c, lid) => void handleStartExercise(c, lid)}
            />
          ))}
        </div>
      )}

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
