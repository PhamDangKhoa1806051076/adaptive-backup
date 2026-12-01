import { useMemo, useState } from "react";
import ReactMarkdown from "react-markdown";
import { Link, useNavigate, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { useCourse, useLesson } from "../api/content";
import { extractApiErrorMessage } from "../api/errors";
import { useProfile } from "../api/insights";
import { useLessonProgress } from "../api/learning";
import { useCurrentSession, useStartSession } from "../api/practice";
import type {
  CourseDetailOut,
  LessonBriefOut,
  LessonOut,
  LessonProgressOut,
  SkillOut,
} from "../api/types";
import {
  IconArrowRight,
  IconAward,
  IconBook,
  IconCheck,
  IconChevronDown,
  IconChevronLeft,
  IconChevronRight,
  IconClock,
  IconList,
  IconMessage,
  IconNote,
  IconPanelToggle,
  IconPlay,
  IconPractice,
  Sparkle,
} from "../components/Icons";
import { LessonTutorChat } from "../components/LessonTutorChat";
import { LiquidSegmentedTabs } from "../components/LiquidTabs";
import { OpenSessionDialog } from "../components/PracticeDialogs";
import { YouTubeLessonPlayer } from "../components/YouTubeLessonPlayer";
import { useLessonTracker, type LessonTracker } from "../hooks/useLessonTracker";
import { usePanelCollapsed } from "../hooks/usePanelCollapsed";

type ClassroomTab = "lecture" | "summary" | "notes" | "exercise" | "tutor";

interface LessonSection {
  id: string;
  title: string;
  markdown: string;
  highlights: string[];
  hasCode: boolean;
}

/** Tách nội dung bài giảng markdown theo các tiêu đề ## để hiển thị từng phần gọn gàng chuẩn LMS. */
function parseLessonSections(body: string): LessonSection[] {
  const normalized = body.replace(/\r\n/g, "\n").trim();
  if (!normalized) return [];

  const lines = normalized.split("\n");
  const rawChunks: { title: string; lines: string[] }[] = [];
  let current: { title: string; lines: string[] } = { title: "Tổng quan bài học", lines: [] };

  for (const line of lines) {
    const h2 = /^##\s+(.+)$/.exec(line);
    if (h2) {
      if (current.lines.some((l) => l.trim().length > 0)) {
        rawChunks.push(current);
      }
      current = { title: h2[1].trim(), lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.lines.some((l) => l.trim().length > 0)) {
    rawChunks.push(current);
  }

  return rawChunks.map((chunk, idx) => {
    const md = chunk.lines.join("\n").trim();
    const highlights: string[] = [];
    let inFence = false;
    for (const l of chunk.lines) {
      if (l.trim().startsWith("```")) {
        inFence = !inFence;
        continue;
      }
      if (inFence) continue;
      const bullet = /^[-*+]\s+(.+)$/.exec(l.trim());
      if (bullet) {
        const clean = bullet[1].replace(/\*\*/g, "").replace(/`/g, "").trim();
        if (clean.length > 6) highlights.push(clean);
      }
    }
    if (highlights.length === 0) {
      const proseLines = chunk.lines.filter((l) => {
        const t = l.trim();
        return t && !t.startsWith("#") && !t.startsWith("```") && !t.startsWith("|");
      });
      if (proseLines.length > 0) {
        const firstPara = proseLines
          .slice(0, 2)
          .join(" ")
          .replace(/\*\*/g, "")
          .replace(/`/g, "")
          .trim();
        if (firstPara) {
          highlights.push(firstPara.length > 180 ? `${firstPara.slice(0, 177)}…` : firstPara);
        }
      } else {
        const tableHeader = chunk.lines.find(
          (l) => l.trim().startsWith("|") && !/^\|[\s-:|]+\|$/.test(l.trim())
        );
        if (tableHeader) {
          const cols = tableHeader
            .split("|")
            .map((c) => c.trim())
            .filter(Boolean);
          if (cols.length > 0) {
            highlights.push(`Bảng so sánh trực quan gồm các cột: ${cols.join(" · ")}.`);
          }
        }
      }
    }
    return {
      id: `sec-${idx}`,
      title: chunk.title,
      markdown: md,
      highlights: highlights.slice(0, 4),
      hasCode: md.includes("```"),
    };
  });
}

function readStorage<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key: string, value: unknown) {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Bỏ qua nếu không thể ghi bộ nhớ cục bộ
  }
}

/* ---------------- Thanh mục lục khóa học bên phải (Curriculum Sidebar) ---------------- */

function CurriculumSidebar({
  course,
  currentLessonId,
  completedCodes,
  collapsed,
  onToggleCollapse,
}: {
  course: CourseDetailOut;
  currentLessonId: number;
  completedCodes: Set<string>;
  collapsed: boolean;
  onToggleCollapse: () => void;
}) {
  const activeUnitId =
    course.units.find((u) => u.lessons.some((l) => l.id === currentLessonId))?.id ??
    course.units[0]?.id;

  const [openMap, setOpenMap] = useState<Record<number, boolean>>(() =>
    activeUnitId ? { [activeUnitId]: true } : {}
  );

  const isUnitOpen = (unitId: number) => openMap[unitId] ?? unitId === activeUnitId;

  const totalLessons = course.units.reduce((sum, u) => sum + u.lessons.length, 0);
  const doneCount = course.units.reduce(
    (sum, u) => sum + u.lessons.filter((l) => completedCodes.has(l.code)).length,
    0
  );
  const progressPct = totalLessons > 0 ? Math.round((doneCount / totalLessons) * 100) : 0;

  if (collapsed) {
    return (
      <aside className="min-w-0">
        <section className="liquid-glass-card rounded-[24px] xl:sticky xl:top-6">
          <div className="hidden flex-col items-center gap-4 px-2 py-5 xl:flex">
            <button
              type="button"
              onClick={onToggleCollapse}
              aria-expanded={false}
              aria-label="Mở mục lục khóa học"
              title="Mở mục lục khóa học"
              className="flex h-9 w-9 items-center justify-center rounded-full text-muted transition hover:bg-white/80 hover:text-ink"
            >
              <IconPanelToggle side="right" size={18} />
            </button>
            <button
              type="button"
              onClick={onToggleCollapse}
              title={`Mục lục khóa học (${doneCount}/${totalLessons} bài)`}
              className="flex flex-col items-center gap-1.5 rounded-[14px] px-1.5 py-2.5 text-brand-ink transition hover:bg-brand-soft/80"
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-[12px] bg-brand-soft">
                <IconList size={17} />
              </span>
              <span className="text-[11px] font-semibold text-ink">{progressPct}%</span>
            </button>
          </div>

          <div className="flex items-center justify-between gap-3 px-4 py-3.5 xl:hidden">
            <div className="min-w-0">
              <p className="text-[14px] font-semibold text-ink">Mục lục khóa học</p>
              <p className="text-[12px] text-muted">
                Đã xong {doneCount}/{totalLessons} bài ({progressPct}%)
              </p>
            </div>
            <button
              type="button"
              onClick={onToggleCollapse}
              className="liquid-glass-pill inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12px] font-medium text-ink"
            >
              <IconPanelToggle side="right" size={15} />
              Mở mục lục
            </button>
          </div>
        </section>
      </aside>
    );
  }

  const lessonNumbers = new Map<number, number>();
  let seq = 0;
  for (const unit of course.units) {
    for (const l of unit.lessons) {
      seq += 1;
      lessonNumbers.set(l.id, seq);
    }
  }

  return (
    <aside className="min-w-0">
      <section className="liquid-glass-card flex flex-col rounded-[24px] p-4 sm:p-5 xl:sticky xl:top-6 xl:max-h-[calc(100vh-48px)]">
        <div className="flex items-start justify-between gap-2.5">
          <div className="min-w-0">
            <p className="eyebrow text-[10px] text-brand-ink">Giáo trình khóa học</p>
            <h2 className="mt-1 line-clamp-2 text-[15px] font-semibold leading-snug text-ink">
              {course.title}
            </h2>
          </div>
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={true}
            aria-label="Thu gọn mục lục khóa học"
            title="Thu gọn mục lục"
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-white/80 hover:text-ink"
          >
            <IconPanelToggle side="right" size={17} />
          </button>
        </div>

        {/* Thanh tiến độ khóa học */}
        <div className="liquid-glass-surface mt-3.5 rounded-[16px] px-3.5 py-2.5">
          <div className="flex items-center justify-between text-[12px]">
            <span className="font-medium text-ink-2">
              {doneCount}/{totalLessons} bài đã hoàn thành
            </span>
            <span className="font-semibold text-brand-ink">{progressPct}%</span>
          </div>
          <span className="mt-2 block h-[6px] overflow-hidden rounded-full bg-track">
            <span
              className="block h-full rounded-full bg-brand transition-all duration-300"
              style={{ width: `${progressPct}%` }}
            />
          </span>
        </div>

        {/* Danh sách chương & bài học */}
        <div className="mt-3.5 flex-1 space-y-2.5 overflow-y-auto pr-0.5">
          {course.units.map((unit) => {
            const open = isUnitOpen(unit.id);
            const unitDone = unit.lessons.filter((l) => completedCodes.has(l.code)).length;
            return (
              <div
                key={unit.id}
                className="overflow-hidden rounded-[16px] border border-white/85 bg-white/55"
              >
                <button
                  type="button"
                  aria-expanded={open}
                  onClick={() => setOpenMap((prev) => ({ ...prev, [unit.id]: !open }))}
                  className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left transition hover:bg-white/75"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-1.5">
                      <span className="rounded-full bg-brand-soft/90 px-2 py-0.5 text-[10px] font-semibold text-brand-ink">
                        Chương {unit.position}
                      </span>
                      <span className="text-[11px] text-muted">
                        {unitDone}/{unit.lessons.length}
                      </span>
                    </div>
                    <p className="mt-1 line-clamp-1 text-[13px] font-semibold text-ink">
                      {unit.title}
                    </p>
                  </div>
                  <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-white/80 text-muted">
                    {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}
                  </span>
                </button>

                {open && (
                  <ul className="space-y-1 border-t border-line/60 px-2 py-2">
                    {unit.lessons.map((l) => {
                      const num = lessonNumbers.get(l.id) ?? 0;
                      const active = l.id === currentLessonId;
                      const done = completedCodes.has(l.code);
                      return (
                        <li key={l.id}>
                          <Link
                            to={`/bai-hoc/${l.id}`}
                            aria-current={active ? "page" : undefined}
                            className={`flex items-start gap-2.5 rounded-[13px] px-2.5 py-2 transition ${
                              active
                                ? "border border-brand/30 bg-brand-soft/90 shadow-xs"
                                : "hover:bg-white/85"
                            }`}
                          >
                            <span
                              className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${
                                active
                                  ? "bg-brand text-white"
                                  : done
                                    ? "bg-[#E8F4EF] text-ok"
                                    : "bg-white text-muted"
                              }`}
                            >
                              {done && !active ? (
                                <IconCheck size={13} />
                              ) : active ? (
                                l.has_video ? (
                                  <IconPlay size={10} />
                                ) : (
                                  <IconBook size={12} />
                                )
                              ) : (
                                num
                              )}
                            </span>
                            <div className="min-w-0 flex-1">
                              <p
                                className={`line-clamp-2 text-[12.5px] leading-snug ${
                                  active ? "font-semibold text-brand-ink" : "font-medium text-ink"
                                }`}
                              >
                                {l.title}
                              </p>
                              <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11px] text-muted">
                                <span>{l.est_minutes} phút</span>
                                <span>·</span>
                                <span>{l.has_video ? "Video" : "Bài đọc"}</span>
                                {l.exercise_count > 0 && (
                                  <span className="rounded-full bg-white/90 px-1.5 py-0.5 text-[10px] font-medium text-brand-ink">
                                    {l.exercise_count} câu
                                  </span>
                                )}
                              </div>
                            </div>
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>

        {/* Lối tắt nhanh sang Lộ trình & Luyện tập */}
        <div className="mt-3.5 grid grid-cols-2 gap-2 border-t border-line/70 pt-3">
          <Link
            to={`/lo-trinh?khoa=${course.id}`}
            className="liquid-glass-pill inline-flex h-[34px] items-center justify-center rounded-full text-[12px] font-medium text-ink transition hover:text-brand-ink"
          >
            Lộ trình tuần
          </Link>
          <Link
            to={`/luyen-tap?khoa=${course.id}`}
            className="liquid-glass-pill inline-flex h-[34px] items-center justify-center rounded-full text-[12px] font-medium text-brand-ink transition hover:bg-brand-soft"
          >
            Luyện kỹ năng
          </Link>
        </div>
      </section>
    </aside>
  );
}

/* ---------------- Nội dung chính phòng học LMS (reset sạch mỗi lần đổi bài) ---------------- */

function LessonClassroom({
  lesson,
  course,
  progress,
  completedCodes,
  tracker,
}: {
  lesson: LessonOut;
  course: CourseDetailOut | undefined;
  progress: LessonProgressOut | null;
  completedCodes: Set<string>;
  tracker: LessonTracker;
}) {
  const navigate = useNavigate();
  const [tab, setTab] = useState<ClassroomTab>("lecture");
  const [sectionIdx, setSectionIdx] = useState<number | "all">(0);
  const [sidebarCollapsed, toggleSidebar] = usePanelCollapsed("luma_lms_curriculum_collapsed");

  const [isCompleting, setIsCompleting] = useState(false);
  const [completeError, setCompleteError] = useState<string | null>(null);
  const [confirmOpenSession, setConfirmOpenSession] = useState(false);
  const [startError, setStartError] = useState<string | null>(null);

  // Ghi chú cá nhân lưu cục bộ theo bài
  const noteKey = `luma_lms_note_${lesson.id}`;
  const [noteText, setNoteText] = useState<string>(() => readStorage<string>(noteKey, ""));
  const [noteSavedAt, setNoteSavedAt] = useState<string | null>(null);

  // Checklist tự kiểm tra kiến thức theo từng mục trong bài
  const checkKey = `luma_lms_checks_${lesson.id}`;
  const [checkedIds, setCheckedIds] = useState<string[]>(() => readStorage<string[]>(checkKey, []));

  const sections = useMemo(() => parseLessonSections(lesson.body), [lesson.body]);
  const effectiveSectionIdx =
    sections.length <= 1 ? "all" : sectionIdx === "all" ? "all" : Math.min(sectionIdx, sections.length - 1);

  const currentSession = useCurrentSession(lesson.exercise_count > 0 ? lesson.course_id : undefined);
  const startSession = useStartSession();

  // Xác định chương hiện tại + bài trước / bài tiếp theo
  const { currentUnit, flatLessons, currentPos, prevLesson, nextLesson } = useMemo(() => {
    const units = course?.units ?? [];
    const flat: LessonBriefOut[] = units.flatMap((u) => u.lessons);
    const pos = flat.findIndex((l) => l.id === lesson.id);
    const unit = units.find((u) => u.id === lesson.unit_id) ?? null;
    return {
      currentUnit: unit,
      flatLessons: flat,
      currentPos: pos,
      prevLesson: pos > 0 ? flat[pos - 1] : null,
      nextLesson: pos >= 0 && pos < flat.length - 1 ? flat[pos + 1] : null,
    };
  }, [course, lesson.id, lesson.unit_id]);

  const linkedSkills: SkillOut[] = useMemo(() => {
    if (!course) return [];
    const idSet = new Set(lesson.skill_ids);
    return course.skills.filter((s) => idSet.has(s.id));
  }, [course, lesson.skill_ids]);

  const watched =
    progress && progress.duration_sec && progress.duration_sec > 0
      ? Math.min(100, Math.round((100 * progress.watched_sec) / progress.duration_sec))
      : null;

  const isCompleted = Boolean(progress?.completed_at) || completedCodes.has(lesson.code);
  const allCompletedCodes = useMemo(() => {
    const next = new Set(completedCodes);
    if (isCompleted) next.add(lesson.code);
    return next;
  }, [completedCodes, isCompleted, lesson.code]);

  const isCurrentLessonExercise =
    currentSession.data?.mode === "lesson_exercise" &&
    currentSession.data.lesson_id === lesson.id;

  const handleComplete = async () => {
    if (isCompleting) return;
    setIsCompleting(true);
    setCompleteError(null);
    try {
      await tracker.complete();
    } catch (err) {
      setCompleteError(extractApiErrorMessage(err, "Không lưu được trạng thái hoàn thành."));
    } finally {
      setIsCompleting(false);
    }
  };

  const launchExercise = async () => {
    setStartError(null);
    try {
      const s = await startSession.mutateAsync({
        course_id: lesson.course_id,
        mode: "lesson_exercise",
        lesson_id: lesson.id,
      });
      setConfirmOpenSession(false);
      navigate(`/luyen-tap/${s.id}`);
    } catch (err) {
      setStartError(extractApiErrorMessage(err, "Không mở được bài tập."));
    }
  };

  const handleExerciseClick = () => {
    if (currentSession.data) {
      setStartError(null);
      setConfirmOpenSession(true);
      return;
    }
    void launchExercise();
  };

  const updateNote = (val: string) => {
    setNoteText(val);
    writeStorage(noteKey, val);
    setNoteSavedAt(
      new Date().toLocaleTimeString("vi-VN", { hour: "2-digit", minute: "2-digit" })
    );
  };

  const toggleCheck = (id: string) => {
    const next = checkedIds.includes(id)
      ? checkedIds.filter((x) => x !== id)
      : [...checkedIds, id];
    setCheckedIds(next);
    writeStorage(checkKey, next);
  };

  const checklistItems = useMemo(() => {
    if (sections.length > 0) {
      return sections.map((s) => ({
        id: s.id,
        label: `Hiểu và áp dụng được mục "${s.title}"`,
      }));
    }
    return [
      { id: "core-1", label: `Nắm được khái niệm trọng tâm của bài "${lesson.title}"` },
      { id: "core-2", label: "Hoàn thành bài tập củng cố sau bài học" },
    ];
  }, [sections, lesson.title]);

  const tabItems = [
    {
      value: "lecture" as const,
      label: "Bài giảng",
      badge: sections.length > 1 ? `${sections.length} phần` : undefined,
      icon: <IconBook size={14} />,
    },
    {
      value: "summary" as const,
      label: "Tóm tắt & Checklist",
      badge: `${checkedIds.length}/${checklistItems.length}`,
      icon: <Sparkle size={13} />,
    },
    {
      value: "notes" as const,
      label: "Ghi chú",
      badge: noteText.trim() ? "Đã lưu" : undefined,
      icon: <IconNote size={14} />,
    },
    {
      value: "exercise" as const,
      label: "Bài tập",
      badge: lesson.exercise_count > 0 ? `${lesson.exercise_count} câu` : undefined,
      icon: <IconPractice size={14} />,
    },
    {
      value: "tutor" as const,
      label: "Hỏi gia sư AI",
      icon: <IconMessage size={14} />,
    },
  ];

  const activeSection =
    effectiveSectionIdx === "all" ? null : sections[effectiveSectionIdx] ?? sections[0] ?? null;

  return (
    <div className="space-y-5">
      {/* Thanh điều hướng trên cùng chuẩn LMS (Liquid Glass) */}
      <div className="liquid-glass-card flex flex-wrap items-center justify-between gap-3 rounded-[22px] px-4 py-3 sm:px-5">
        <div className="flex min-w-0 items-center gap-2.5">
          <Link
            to={`/thu-vien?khoa=${lesson.course_id}`}
            className="liquid-glass-pill inline-flex h-[34px] shrink-0 items-center gap-1 rounded-full px-3 text-[12.5px] font-medium text-ink transition hover:text-brand-ink"
          >
            <IconChevronLeft size={15} />
            Thư viện
          </Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-muted">
              {course && (
                <span className="truncate font-medium text-ink-2">
                  {course.title.split(":")[0]}
                </span>
              )}
              {currentUnit && (
                <>
                  <span>·</span>
                  <span className="truncate text-brand-ink">
                    Chương {currentUnit.position}: {currentUnit.title}
                  </span>
                </>
              )}
            </div>
            <p className="truncate text-[13px] font-semibold text-ink">
              {currentPos >= 0
                ? `Bài ${currentPos + 1}/${flatLessons.length} · ${lesson.title}`
                : lesson.title}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {prevLesson && (
            <Link
              to={`/bai-hoc/${prevLesson.id}`}
              title={`Bài trước: ${prevLesson.title}`}
              className="liquid-glass-pill inline-flex h-[34px] items-center gap-1 rounded-full px-3 text-[12px] font-medium text-ink transition hover:text-brand-ink"
            >
              <IconChevronLeft size={14} />
              <span className="hidden sm:inline">Bài trước</span>
            </Link>
          )}
          {nextLesson && (
            <Link
              to={`/bai-hoc/${nextLesson.id}`}
              title={`Bài tiếp theo: ${nextLesson.title}`}
              className="liquid-glass-pill inline-flex h-[34px] items-center gap-1 rounded-full px-3 text-[12px] font-medium text-brand-ink transition hover:bg-brand-soft"
            >
              <span className="hidden sm:inline">Bài tiếp</span>
              <IconChevronRight size={14} />
            </Link>
          )}
        </div>
      </div>

      {/* Bố cục 2 cột LMS: Sân khấu học tập (trái) + Giáo trình khóa học (phải) */}
      <div
        className={`grid gap-6 ${
          course
            ? sidebarCollapsed
              ? "xl:grid-cols-[minmax(0,1fr)_72px]"
              : "xl:grid-cols-[minmax(0,1fr)_336px]"
            : ""
        }`}
      >
        <div className="min-w-0 space-y-5">
          {/* Phần đầu bài học: Video Player hoặc LMS Header Card cho bài đọc */}
          {lesson.video?.provider === "youtube" ? (
            <section className="liquid-glass-card overflow-hidden rounded-[24px] p-3 sm:p-4">
              <YouTubeLessonPlayer
                key={`player-${lesson.id}`}
                videoId={lesson.video.id}
                title={lesson.title}
                durationSec={lesson.video.duration_sec}
                startSec={progress?.last_position_sec ?? 0}
                tracker={tracker}
              />
              <div className="mt-4 flex flex-wrap items-start justify-between gap-3 px-1.5 pb-1">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full bg-brand-soft px-2.5 py-0.5 text-[11px] font-semibold text-brand-ink">
                      Video bài giảng
                    </span>
                    <span className="inline-flex items-center gap-1 text-[12px] text-muted">
                      <IconClock size={13} /> ~{lesson.est_minutes} phút
                    </span>
                    {watched !== null && (
                      <span className="rounded-full bg-sky-soft px-2.5 py-0.5 text-[11px] font-medium text-sky">
                        Đã xem {watched}%
                      </span>
                    )}
                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F4EF] px-2.5 py-0.5 text-[11px] font-semibold text-ok">
                        <IconCheck size={12} /> Đã học xong
                      </span>
                    )}
                  </div>
                  <h1 className="mt-2 text-[22px] font-semibold leading-snug tracking-[-0.015em] text-ink sm:text-[24px]">
                    {lesson.title}
                  </h1>
                </div>
              </div>
            </section>
          ) : (
            <section className="liquid-glass-card relative overflow-hidden rounded-[24px] px-5 py-5 sm:px-7 sm:py-6">
              <div
                aria-hidden="true"
                className="pointer-events-none absolute -right-12 -top-12 h-44 w-44 rounded-full bg-brand/10 blur-2xl"
              />
              <div className="relative flex flex-wrap items-start justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-full bg-brand-soft px-3 py-1 text-[11px] font-semibold text-brand-ink">
                      <IconBook size={12} /> Bài giảng tương tác
                    </span>
                    <span className="inline-flex items-center gap-1 rounded-full bg-white/80 px-2.5 py-1 text-[11.5px] text-muted">
                      <IconClock size={12} /> {lesson.est_minutes} phút đọc
                    </span>
                    {sections.length > 1 && (
                      <span className="rounded-full bg-white/80 px-2.5 py-1 text-[11.5px] text-muted">
                        {sections.length} phần kiến thức
                      </span>
                    )}
                    {isCompleted && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#E8F4EF] px-2.5 py-1 text-[11px] font-semibold text-ok">
                        <IconCheck size={12} /> Đã học xong
                      </span>
                    )}
                  </div>
                  <h1 className="mt-3 text-[23px] font-semibold leading-snug tracking-[-0.015em] text-ink sm:text-[26px]">
                    {lesson.title}
                  </h1>
                  {linkedSkills.length > 0 && (
                    <div className="mt-3 flex flex-wrap items-center gap-1.5">
                      <span className="text-[11.5px] text-muted">Kỹ năng rèn luyện:</span>
                      {linkedSkills.map((sk) => (
                        <span
                          key={sk.id}
                          className="rounded-full border border-white/90 bg-white/75 px-2.5 py-0.5 text-[11.5px] font-medium text-ink-2"
                        >
                          {sk.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {lesson.exercise_count > 0 && (
                  <button
                    type="button"
                    disabled={currentSession.isPending || startSession.isPending}
                    onClick={handleExerciseClick}
                    className="liquid-glass-thumb inline-flex h-[40px] shrink-0 items-center gap-2 rounded-full px-4 text-[13px] font-semibold text-white transition hover:brightness-105 disabled:opacity-60"
                  >
                    <IconPractice size={15} />
                    {isCurrentLessonExercise && currentSession.data
                      ? `Làm tiếp (${currentSession.data.answered}/${currentSession.data.total})`
                      : `Bài tập (${lesson.exercise_count} câu)`}
                  </button>
                )}
              </div>
            </section>
          )}

          {/* Thanh chuyển Tab LMS Liquid Glass */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <LiquidSegmentedTabs
              items={tabItems}
              value={tab}
              onChange={setTab}
              ariaLabel="Nội dung lớp học"
            />
          </div>

          {/* TAB 1: BÀI GIẢNG — Chia từng phần để đọc không bị dài lê thê */}
          {tab === "lecture" && (
            <section className="liquid-glass-card rounded-[24px] px-5 py-5 sm:px-7 sm:py-6">
              {sections.length > 1 && (
                <div className="mb-5 border-b border-line/80 pb-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="eyebrow text-[10.5px] text-muted">
                      Chọn từng phần để đọc tập trung ({sections.length} mục)
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        setSectionIdx((prev) => (prev === "all" ? 0 : "all"))
                      }
                      className="text-[12px] font-medium text-brand-ink hover:underline"
                    >
                      {effectiveSectionIdx === "all" ? "Chuyển về xem từng phần" : "Xem toàn bộ bài"}
                    </button>
                  </div>
                  <div className="mt-2.5 flex flex-wrap gap-1.5">
                    {sections.map((sec, idx) => {
                      const active = effectiveSectionIdx === idx;
                      return (
                        <button
                          key={sec.id}
                          type="button"
                          onClick={() => setSectionIdx(idx)}
                          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-[12px] transition ${
                            active
                              ? "bg-ink font-semibold text-white shadow-xs"
                              : "liquid-glass-pill text-ink-2 hover:text-brand-ink"
                          }`}
                        >
                          <span
                            className={`flex h-4 w-4 items-center justify-center rounded-full text-[10px] ${
                              active ? "bg-white/20 text-white" : "bg-brand-soft text-brand-ink"
                            }`}
                          >
                            {idx + 1}
                          </span>
                          <span className="max-w-[220px] truncate">{sec.title}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {effectiveSectionIdx === "all" ? (
                <article className="lms-prose prose prose-sm max-w-none text-[15px] sm:prose-base prose-a:text-brand-ink prose-code:before:content-none prose-code:after:content-none">
                  <ReactMarkdown remarkPlugins={[remarkGfm]}>{lesson.body}</ReactMarkdown>
                </article>
              ) : activeSection ? (
                <div>
                  <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span className="flex h-7 w-7 items-center justify-center rounded-[10px] bg-brand-soft text-[12px] font-semibold text-brand-ink">
                        {(effectiveSectionIdx as number) + 1}
                      </span>
                      <h2 className="text-[19px] font-semibold text-ink">{activeSection.title}</h2>
                    </div>
                    <span className="rounded-full bg-white/80 px-2.5 py-1 text-[11px] font-medium text-muted">
                      Phần {(effectiveSectionIdx as number) + 1} / {sections.length}
                    </span>
                  </div>

                  <article className="lms-prose prose prose-sm max-w-none text-[15px] sm:prose-base prose-a:text-brand-ink prose-code:before:content-none prose-code:after:content-none">
                    <ReactMarkdown remarkPlugins={[remarkGfm]}>
                      {activeSection.markdown}
                    </ReactMarkdown>
                  </article>

                  {/* Điều hướng chuyển nhanh giữa các phần ngay trong bài */}
                  <div className="mt-6 flex flex-wrap items-center justify-between gap-3 border-t border-line/70 pt-4">
                    <button
                      type="button"
                      disabled={effectiveSectionIdx === 0}
                      onClick={() => setSectionIdx(Math.max(0, (effectiveSectionIdx as number) - 1))}
                      className="liquid-glass-pill inline-flex h-[36px] items-center gap-1.5 rounded-full px-4 text-[12.5px] font-medium text-ink transition hover:text-brand-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <IconChevronLeft size={14} /> Phần trước
                    </button>

                    {(effectiveSectionIdx as number) < sections.length - 1 ? (
                      <button
                        type="button"
                        onClick={() => setSectionIdx((effectiveSectionIdx as number) + 1)}
                        className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-brand-soft px-4 text-[12.5px] font-semibold text-brand-ink transition hover:bg-brand hover:text-white"
                      >
                        Tiếp: {sections[(effectiveSectionIdx as number) + 1].title}
                        <IconChevronRight size={14} />
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setTab(lesson.exercise_count > 0 ? "exercise" : "summary")}
                        className="inline-flex h-[36px] items-center gap-1.5 rounded-full bg-brand px-4 text-[12.5px] font-semibold text-white transition hover:bg-brand-deep"
                      >
                        {lesson.exercise_count > 0
                          ? `Sang làm bài tập (${lesson.exercise_count} câu)`
                          : "Xem Tóm tắt & Checklist"}
                        <IconArrowRight size={14} />
                      </button>
                    )}
                  </div>
                </div>
              ) : (
                <p className="py-8 text-center text-[14px] text-muted">
                  Bài học này chưa có nội dung văn bản chi tiết.
                </p>
              )}
            </section>
          )}

          {/* TAB 2: TÓM TẮT & CHECKLIST TỰ KIỂM TRA */}
          {tab === "summary" && (
            <section className="space-y-4">
              <div className="liquid-glass-card rounded-[24px] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[17px] font-semibold text-ink">
                      Điểm cốt lõi cần nhớ
                    </h2>
                    <p className="mt-0.5 text-[12.5px] text-muted">
                      Rút gọn từ từng phần của bài giảng để ôn nhanh trước khi làm bài tập.
                    </p>
                  </div>
                  <span className="rounded-full bg-brand-soft px-3 py-1 text-[11.5px] font-semibold text-brand-ink">
                    {sections.length} trọng tâm
                  </span>
                </div>

                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {sections.map((sec, idx) => (
                    <div
                      key={sec.id}
                      className="liquid-glass-surface flex flex-col rounded-[18px] p-4"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-2">
                          <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-soft text-[11px] font-semibold text-brand-ink">
                            {idx + 1}
                          </span>
                          <h3 className="text-[14px] font-semibold text-ink">{sec.title}</h3>
                        </span>
                        {sec.hasCode && (
                          <span className="rounded-full bg-ink/5 px-2 py-0.5 text-[10px] font-medium text-muted">
                            Có ví dụ code
                          </span>
                        )}
                      </div>
                      <ul className="mt-2.5 space-y-1.5 text-[12.5px] leading-relaxed text-ink-2">
                        {sec.highlights.map((h, i) => (
                          <li key={i} className="flex items-start gap-2">
                            <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-brand" />
                            <span>{h}</span>
                          </li>
                        ))}
                      </ul>
                      <button
                        type="button"
                        onClick={() => {
                          setSectionIdx(idx);
                          setTab("lecture");
                        }}
                        className="mt-auto pt-3 text-left text-[12px] font-medium text-brand-ink hover:underline"
                      >
                        Đọc chi tiết phần này →
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="liquid-glass-card rounded-[24px] p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h2 className="text-[16px] font-semibold text-ink">Checklist tự kiểm tra</h2>
                    <p className="mt-0.5 text-[12px] text-muted">
                      Tích chọn các mục bạn đã hiểu rõ để theo dõi mức độ sẵn sàng.
                    </p>
                  </div>
                  <span className="rounded-full bg-[#E8F4EF] px-3 py-1 text-[12px] font-semibold text-ok">
                    {checkedIds.length}/{checklistItems.length} đã nắm
                  </span>
                </div>
                <ul className="mt-4 space-y-2">
                  {checklistItems.map((item) => {
                    const checked = checkedIds.includes(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          onClick={() => toggleCheck(item.id)}
                          className={`flex w-full items-center gap-3 rounded-[15px] border px-4 py-3 text-left text-[13.5px] transition ${
                            checked
                              ? "border-ok/30 bg-[#E8F4EF]/75 text-ink"
                              : "border-white/85 bg-white/70 text-ink-2 hover:bg-white"
                          }`}
                        >
                          <span
                            className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border transition ${
                              checked
                                ? "border-ok bg-ok text-white"
                                : "border-field bg-white text-transparent"
                            }`}
                          >
                            <IconCheck size={12} />
                          </span>
                          <span className={checked ? "line-through opacity-75" : ""}>
                            {item.label}
                          </span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </div>
            </section>
          )}

          {/* TAB 3: GHI CHÚ CÁ NHÂN */}
          {tab === "notes" && (
            <section className="liquid-glass-card rounded-[24px] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h2 className="text-[17px] font-semibold text-ink">Sổ tay ghi chú bài học</h2>
                  <p className="mt-0.5 text-[12.5px] text-muted">
                    Tự động lưu trên trình duyệt theo từng bài để bạn xem lại trước khi ôn thi.
                  </p>
                </div>
                {noteSavedAt && (
                  <span className="rounded-full bg-[#E8F4EF] px-3 py-1 text-[11.5px] font-medium text-ok">
                    Đã lưu lúc {noteSavedAt}
                  </span>
                )}
              </div>

              <div className="mt-3.5 flex flex-wrap gap-1.5">
                {[
                  "• Ý chính cần nhớ: ",
                  "• Lỗi hay nhầm: ",
                  "• Ví dụ áp dụng thực tế: ",
                ].map((tpl) => (
                  <button
                    key={tpl}
                    type="button"
                    onClick={() => updateNote(noteText ? `${noteText}\n${tpl}` : tpl)}
                    className="liquid-glass-pill rounded-full px-3 py-1 text-[11.5px] font-medium text-ink-2 transition hover:text-brand-ink"
                  >
                    + {tpl.replace(/^•\s*/, "").replace(/:\s*$/, "")}
                  </button>
                ))}
              </div>

              <textarea
                value={noteText}
                onChange={(e) => updateNote(e.target.value)}
                rows={8}
                placeholder={`Ghi lại công thức, cú pháp hoặc điểm dễ nhầm của bài "${lesson.title}"…`}
                className="liquid-glass-input mt-3.5 w-full rounded-[18px] p-4 text-[14px] leading-relaxed text-ink placeholder:text-faint"
              />
            </section>
          )}

          {/* TAB 5: GIA SƯ AI — hỏi đáp theo nội dung bài và kết quả học của bạn */}
          {tab === "tutor" && (
            <LessonTutorChat
              lesson={lesson}
              sectionTitles={sections.map((s) => s.title)}
              skills={linkedSkills}
            />
          )}

          {/* TAB 4: BÀI TẬP BÀI NÀY */}
          {tab === "exercise" && (
            <section className="liquid-glass-card rounded-[24px] p-5 sm:p-6">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="flex items-start gap-3.5">
                  <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-[16px] bg-brand-soft text-brand-ink">
                    <IconAward size={22} />
                  </span>
                  <div>
                    <p className="eyebrow text-[10.5px] text-brand-ink">Thực hành củng cố</p>
                    <h2 className="mt-1 text-[19px] font-semibold text-ink">
                      Bài tập cho “{lesson.title}”
                    </h2>
                    <p className="mt-1 text-[13px] text-muted">
                      {lesson.exercise_count > 0
                        ? `Gồm ${lesson.exercise_count} câu hỏi trắc nghiệm bám sát nội dung bài giảng, có lời giải từng phương án và tự động cập nhật bảng Năng lực.`
                        : "Bài học này không có bộ bài tập riêng. Bạn có thể chuyển sang trang Luyện tập để rèn kỹ năng tổng hợp của khóa."}
                    </p>
                  </div>
                </div>
              </div>

              {linkedSkills.length > 0 && (
                <div className="mt-4 grid gap-2.5 sm:grid-cols-2">
                  {linkedSkills.map((sk) => (
                    <div key={sk.id} className="liquid-glass-surface rounded-[16px] px-4 py-3">
                      <p className="text-[13.5px] font-semibold text-ink">{sk.name}</p>
                      {sk.description && (
                        <p className="mt-1 line-clamp-2 text-[12px] text-muted">{sk.description}</p>
                      )}
                    </div>
                  ))}
                </div>
              )}

              <div className="mt-5 flex flex-wrap items-center gap-3">
                {lesson.exercise_count > 0 ? (
                  isCurrentLessonExercise && currentSession.data ? (
                    <Link
                      to={`/luyen-tap/${currentSession.data.id}`}
                      className="liquid-glass-thumb inline-flex h-[42px] items-center gap-2 rounded-full px-6 text-[13.5px] font-semibold text-white transition hover:brightness-105"
                    >
                      Làm tiếp bài tập ({currentSession.data.answered}/{currentSession.data.total})
                      <IconArrowRight size={15} />
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={currentSession.isPending || startSession.isPending}
                      onClick={handleExerciseClick}
                      className="liquid-glass-thumb inline-flex h-[42px] items-center gap-2 rounded-full px-6 text-[13.5px] font-semibold text-white transition hover:brightness-105 disabled:opacity-60"
                    >
                      {startSession.isPending && !confirmOpenSession
                        ? "Đang mở bài tập…"
                        : `Bắt đầu làm ${lesson.exercise_count} câu bài tập`}
                      <IconArrowRight size={15} />
                    </button>
                  )
                ) : (
                  <Link
                    to={`/luyen-tap?khoa=${lesson.course_id}`}
                    className="liquid-glass-thumb inline-flex h-[42px] items-center gap-2 rounded-full px-6 text-[13.5px] font-semibold text-white"
                  >
                    Sang trung tâm Luyện tập <IconArrowRight size={15} />
                  </Link>
                )}
              </div>
            </section>
          )}

          {/* Thanh hành động chân trang LMS (Đánh dấu hoàn thành + chuyển bài liền mạch) */}
          <section className="liquid-glass-card rounded-[22px] px-5 py-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-[12.5px] text-muted">
                {watched !== null
                  ? `Đã xem ${watched}% video`
                  : lesson.video
                    ? "Bài học video"
                    : "Bài giảng tương tác"}
                {currentPos >= 0 && ` · Bài ${currentPos + 1}/${flatLessons.length}`}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {lesson.exercise_count > 0 &&
                  (isCurrentLessonExercise && currentSession.data ? (
                    <Link
                      to={`/luyen-tap/${currentSession.data.id}`}
                      className="inline-flex h-[40px] items-center rounded-full bg-brand-soft px-4 text-[13px] font-semibold text-brand-ink transition hover:brightness-95"
                    >
                      Làm tiếp ({currentSession.data.answered}/{currentSession.data.total})
                    </Link>
                  ) : (
                    <button
                      type="button"
                      disabled={currentSession.isPending || startSession.isPending}
                      onClick={handleExerciseClick}
                      className="liquid-glass-pill inline-flex h-[40px] items-center rounded-full px-4 text-[13px] font-medium text-ink transition hover:text-brand-ink disabled:opacity-60"
                    >
                      {startSession.isPending && !confirmOpenSession
                        ? "Đang mở…"
                        : `Làm bài tập (${lesson.exercise_count} câu)`}
                    </button>
                  ))}

                {isCompleted ? (
                  <span className="inline-flex h-[40px] items-center gap-1.5 rounded-full bg-[#E8F4EF] px-4 text-[13px] font-semibold text-ok">
                    <IconCheck size={15} /> Đã học xong
                  </span>
                ) : (
                  <button
                    type="button"
                    disabled={isCompleting}
                    onClick={() => void handleComplete()}
                    className="inline-flex h-[40px] items-center gap-1.5 rounded-full bg-ink px-5 text-[13px] font-medium text-white shadow-sm transition hover:bg-black disabled:opacity-60"
                  >
                    <IconCheck size={15} />
                    {isCompleting ? "Đang lưu…" : "Đánh dấu đã học xong"}
                  </button>
                )}

                {nextLesson && (
                  <Link
                    to={`/bai-hoc/${nextLesson.id}`}
                    className="liquid-glass-thumb inline-flex h-[40px] items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white transition hover:brightness-105"
                  >
                    Bài tiếp theo <IconArrowRight size={14} />
                  </Link>
                )}
              </div>
            </div>
            {completeError && <p className="mt-2 text-[12px] text-warn">{completeError}</p>}
            {startError && !confirmOpenSession && (
              <p className="mt-2 text-[12px] text-warn">{startError}</p>
            )}
          </section>
        </div>

        {/* Cột phải: Mục lục khóa học LMS */}
        {course && (
          <CurriculumSidebar
            key={`cur-${course.id}-${lesson.unit_id}`}
            course={course}
            currentLessonId={lesson.id}
            completedCodes={allCompletedCodes}
            collapsed={sidebarCollapsed}
            onToggleCollapse={toggleSidebar}
          />
        )}
      </div>

      <OpenSessionDialog
        open={confirmOpenSession}
        currentSession={currentSession.data ?? null}
        course={course}
        pending={startSession.isPending}
        error={confirmOpenSession ? startError : null}
        onContinueExisting={() => {
          if (currentSession.data) {
            setConfirmOpenSession(false);
            navigate(`/luyen-tap/${currentSession.data.id}`);
          }
        }}
        onAbandonAndStart={() => void launchExercise()}
        onClose={() => {
          setConfirmOpenSession(false);
          setStartError(null);
        }}
      />
    </div>
  );
}

/** Phòng học LMS chuẩn: video/bài giảng chia phần + tóm tắt + ghi chú + bài tập + mục lục khóa học. */
export function LessonPage() {
  const { id } = useParams();
  const lessonId = Number(id);
  const { data: lesson, isPending, error } = useLesson(lessonId);
  const progress = useLessonProgress(lessonId);
  const course = useCourse(lesson?.course_id);
  const profile = useProfile(lesson?.course_id);
  const tracker = useLessonTracker(lesson ? lessonId : Number.NaN);

  const completedCodes = useMemo(() => {
    const set = new Set<string>();
    for (const l of profile.data?.lessons ?? []) {
      if (l.state === "completed") set.add(l.lesson);
    }
    return set;
  }, [profile.data?.lessons]);

  if (isPending) {
    return (
      <div className="space-y-5">
        <div className="h-14 animate-pulse rounded-[22px] bg-white/80" />
        <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_336px]">
          <div className="h-[460px] animate-pulse rounded-[24px] bg-white/80" />
          <div className="h-[460px] animate-pulse rounded-[24px] bg-white/80" />
        </div>
      </div>
    );
  }

  if (error || !lesson) {
    return (
      <div className="mx-auto max-w-[780px] space-y-4">
        <Link
          to="/thu-vien"
          className="liquid-glass-pill inline-flex h-[36px] items-center gap-1.5 rounded-full px-3.5 text-[13px] font-medium text-ink"
        >
          <IconChevronLeft size={15} /> Thư viện học liệu
        </Link>
        <section className="liquid-glass-card rounded-[24px] px-6 py-10 text-center text-[14px] text-muted">
          {extractApiErrorMessage(error, "Không tải được bài học.")}
        </section>
      </div>
    );
  }

  return (
    <LessonClassroom
      key={lesson.id}
      lesson={lesson}
      course={course.data}
      progress={progress.data ?? null}
      completedCodes={completedCodes}
      tracker={tracker}
    />
  );
}
