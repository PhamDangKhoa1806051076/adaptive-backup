import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { ArrowLeft, ArrowRight, CheckCircle2 } from "lucide-react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Markdown from "react-markdown";
import { Link, useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { extractApiErrorMessage } from "../api/errors";
import {
  completeLesson,
  getLesson,
  getSubjectLessons,
  openLesson,
  recordLessonProgress,
} from "../api/lessons";
import { queryKeys } from "../api/queryKeys";
import type {
  LessonDetailOut,
  LessonProgressIn,
  LessonProgressOut,
  LessonProgressRecordOut,
} from "../api/types";
import { LessonStatusBadge } from "../components/lessons/LessonStatusBadge";
import { LessonVideoPlayer } from "../components/lessons/LessonVideoPlayer";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
import { Spinner } from "../components/ui/Spinner";
import { useSubject } from "../context/useSubject";

interface ParsedQuickQuestion {
  index: number;
  prompt: string;
  options: Array<{ label: string; text: string }>;
  correctLabel: string;
  explanation: string;
}

function parseQuickChecksFromMarkdown(body: string): ParsedQuickQuestion[] {
  const regex =
    /\*\*Ví dụ (\d+)\.\*\*\s+([^\n]+)\n\(A\)\s*([^(]+?)\s*\(B\)\s*([^(]+?)\s*\(C\)\s*([^(]+?)\s*\(D\)\s*([^\n]+)\n+Đáp án \*\*\(([A-D])\)\*\*\.\s*([^\n]+)/g;
  const items: ParsedQuickQuestion[] = [];
  let match = regex.exec(body);
  while (match !== null) {
    items.push({
      index: Number(match[1]),
      prompt: match[2].trim(),
      options: [
        { label: "A", text: match[3].trim() },
        { label: "B", text: match[4].trim() },
        { label: "C", text: match[5].trim() },
        { label: "D", text: match[6].trim() },
      ],
      correctLabel: match[7].trim(),
      explanation: match[8].trim(),
    });
    match = regex.exec(body);
  }
  return items.slice(0, 2);
}

function QuickCheckSection({ items }: { items: ParsedQuickQuestion[] }) {
  const [selectedByIdx, setSelectedByIdx] = useState<Record<number, string>>(
    {}
  );

  if (items.length === 0) {
    return null;
  }

  return (
    <div className="space-y-4 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:p-5">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-slate-900">
          Kiểm tra nhanh kiến thức
        </h2>
        <span className="text-xs text-slate-400">Chọn đáp án để đối chiếu</span>
      </div>

      <div className="space-y-4">
        {items.map((item) => {
          const picked = selectedByIdx[item.index] ?? null;
          return (
            <div
              key={item.index}
              className="space-y-3 rounded-xl border border-slate-200 bg-white p-4"
            >
              <p className="text-sm font-medium text-slate-900">
                <span className="mr-1.5 font-mono text-xs font-bold text-slate-400">
                  {`#${item.index}`}
                </span>
                {item.prompt}
              </p>

              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                {item.options.map((opt) => {
                  const isPicked = picked === opt.label;
                  const isRight = opt.label === item.correctLabel;
                  let btnClass =
                    "border-slate-200 bg-white text-slate-700 hover:bg-slate-50";
                  if (picked !== null) {
                    if (isRight) {
                      btnClass =
                        "border-emerald-500 bg-emerald-50 text-emerald-900 font-semibold";
                    } else if (isPicked) {
                      btnClass =
                        "border-rose-400 bg-rose-50 text-rose-900 font-semibold";
                    } else {
                      btnClass = "border-slate-200 bg-slate-50 text-slate-400";
                    }
                  }

                  return (
                    <button
                      key={opt.label}
                      type="button"
                      onClick={() =>
                        setSelectedByIdx((prev) => ({
                          ...prev,
                          [item.index]: opt.label,
                        }))
                      }
                      className={`flex items-center gap-2.5 rounded-lg border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${btnClass}`}
                    >
                      <span className="font-mono font-bold">{opt.label}.</span>
                      <span>{opt.text}</span>
                    </button>
                  );
                })}
              </div>

              {picked !== null ? (
                <p className="rounded-lg bg-slate-50 px-3 py-2 text-xs text-slate-600">
                  <span
                    className={`mr-1.5 font-bold ${
                      picked === item.correctLabel
                        ? "text-emerald-700"
                        : "text-rose-700"
                    }`}
                  >
                    {picked === item.correctLabel
                      ? "Chính xác."
                      : `Đáp án đúng: (${item.correctLabel}).`}
                  </span>
                  {item.explanation}
                </p>
              ) : null}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function parsePositiveLessonId(idParam: string | undefined): number | null {
  if (!idParam || !/^\d+$/.test(idParam)) {
    return null;
  }
  const parsed = Number(idParam);
  if (!Number.isSafeInteger(parsed) || parsed <= 0) {
    return null;
  }
  return parsed;
}

function LessonNotFoundCard({ message }: { message: string }) {
  return (
    <Card>
      <div className="space-y-3 py-4 text-center">
        <p className="text-2xl font-bold text-slate-900">404</p>
        <p className="text-sm text-slate-500">{message}</p>
        <div className="pt-2">
          <LinkButton to="/courses" size="sm">
            Quay lại Khóa học
          </LinkButton>
        </div>
      </div>
    </Card>
  );
}

function LessonDetailView({ lessonId }: { lessonId: number }) {
  const queryClient = useQueryClient();
  const { effectiveSubjectId } = useSubject();
  const openedLessonIdRef = useRef<number | null>(null);
  const [completionBannerVisible, setCompletionBannerVisible] = useState(false);

  const lessonQuery = useQuery({
    queryKey: queryKeys.lesson(lessonId),
    queryFn: () => getLesson(lessonId),
  });

  const curriculumQuery = useQuery({
    queryKey: queryKeys.lessons(effectiveSubjectId ?? 0),
    queryFn: () =>
      effectiveSubjectId !== null
        ? getSubjectLessons(effectiveSubjectId)
        : Promise.resolve([]),
    enabled: effectiveSubjectId !== null,
  });

  const hasLessonData = Boolean(lessonQuery.data);

  useEffect(() => {
    if (!hasLessonData || openedLessonIdRef.current === lessonId) {
      return;
    }
    openedLessonIdRef.current = lessonId;

    void openLesson(lessonId)
      .then((progress) => {
        queryClient.setQueryData<LessonDetailOut>(
          queryKeys.lesson(lessonId),
          (oldData) => {
            if (!oldData || oldData.progress.status !== "not_started") {
              return oldData;
            }
            return { ...oldData, progress };
          }
        );
        void queryClient.invalidateQueries({
          queryKey: queryKeys.lessonsRoot,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.recommendationsRoot,
        });
        void queryClient.invalidateQueries({
          queryKey: queryKeys.analyticsRoot,
        });
      })
      .catch(() => {});
  }, [hasLessonData, lessonId, queryClient]);

  const handleRecordProgress = useCallback(
    async (payload: LessonProgressIn): Promise<LessonProgressRecordOut> => {
      const recordOut = await recordLessonProgress(lessonId, payload);
      const { just_completed: justCompleted, ...progressFields } = recordOut;
      const nextProgress: LessonProgressOut = progressFields;

      queryClient.setQueryData<LessonDetailOut>(
        queryKeys.lesson(lessonId),
        (oldData) => (oldData ? { ...oldData, progress: nextProgress } : oldData)
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.lessonsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.analyticsRoot,
      });

      if (justCompleted) {
        setCompletionBannerVisible(true);
      }

      return recordOut;
    },
    [lessonId, queryClient]
  );

  const completeMutation = useMutation<LessonProgressOut, unknown, void>({
    mutationFn: () => completeLesson(lessonId),
    onSuccess: (progress) => {
      queryClient.setQueryData<LessonDetailOut>(
        queryKeys.lesson(lessonId),
        (oldData) => (oldData ? { ...oldData, progress } : oldData)
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.lessonsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.recommendationsRoot,
      });
      void queryClient.invalidateQueries({
        queryKey: queryKeys.analyticsRoot,
      });
      setCompletionBannerVisible(true);
    },
  });

  const quickChecks = useMemo(
    () =>
      lessonQuery.data
        ? parseQuickChecksFromMarkdown(lessonQuery.data.body)
        : [],
    [lessonQuery.data]
  );

  if (lessonQuery.isPending) {
    return (
      <Card>
        <div className="flex items-center gap-2.5 py-6 text-slate-500">
          <Spinner size="sm" className="text-indigo-600" />
          <span className="text-sm">Đang tải bài giảng...</span>
        </div>
      </Card>
    );
  }

  if (lessonQuery.isError && !lessonQuery.data) {
    if (
      axios.isAxiosError(lessonQuery.error) &&
      lessonQuery.error.response?.status === 404
    ) {
      return (
        <LessonNotFoundCard message="Bài giảng này không tồn tại hoặc hiện không khả dụng." />
      );
    }

    return (
      <Card>
        <div className="space-y-3">
          <Alert variant="error">
            {extractApiErrorMessage(
              lessonQuery.error,
              "Không thể tải nội dung bài giảng."
            )}
          </Alert>
          <div className="flex gap-2">
            <Button
              size="sm"
              onClick={() => void lessonQuery.refetch()}
              isLoading={lessonQuery.isFetching}
            >
              Thử lại
            </Button>
            <LinkButton to="/courses" variant="outline" size="sm">
              Quay lại Khóa học
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }

  const lesson = lessonQuery.data;
  if (!lesson) {
    return <LessonNotFoundCard message="Không tìm thấy dữ liệu bài giảng." />;
  }

  const isCompleted = lesson.progress.status === "completed";
  const skillGroups = curriculumQuery.data ?? [];
  const flatLessons = skillGroups.flatMap((g) =>
    g.lessons.map((l) => ({ ...l, skillName: g.skill.name }))
  );
  const currentIdx = flatLessons.findIndex((l) => l.id === lesson.id);
  const prevLesson = currentIdx > 0 ? flatLessons[currentIdx - 1] : null;
  const nextLesson =
    currentIdx >= 0 && currentIdx < flatLessons.length - 1
      ? flatLessons[currentIdx + 1]
      : null;

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <Link
          to="/courses"
          className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-600 hover:text-slate-900"
        >
          <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Khóa học</span>
        </Link>

        <div className="flex items-center gap-2">
          {prevLesson ? (
            <LinkButton
              to={`/lessons/${prevLesson.id}`}
              variant="outline"
              size="sm"
            >
              Bài trước
            </LinkButton>
          ) : null}
          {nextLesson ? (
            <LinkButton
              to={`/lessons/${nextLesson.id}`}
              variant="outline"
              size="sm"
            >
              <span>Bài tiếp</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </LinkButton>
          ) : null}
        </div>
      </div>

      {completionBannerVisible ? (
        <Alert variant="success">Đã hoàn thành bài học.</Alert>
      ) : null}

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Cột nội dung chính */}
        <div className="lg:col-span-8">
          <Card>
            <div className="space-y-5">
              <div className="space-y-2 border-b border-slate-100 pb-4">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="rounded bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-700">
                    {lesson.skill.name}
                  </span>
                  <LessonStatusBadge status={lesson.progress.status} />
                </div>

                <h1 className="text-lg font-bold text-slate-900 sm:text-xl">
                  {lesson.title}
                </h1>

                {lesson.prerequisites.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    {`Kiến thức nền: ${lesson.prerequisites.map((s) => s.name).join(", ")}`}
                  </p>
                ) : null}
              </div>

              {lesson.video !== null ? (
                <LessonVideoPlayer
                  key={`${lesson.id}-${lesson.video.id}`}
                  lessonId={lesson.id}
                  video={lesson.video}
                  initialProgress={lesson.progress}
                  onRecordProgress={handleRecordProgress}
                />
              ) : null}

              <div className="prose prose-slate prose-sm sm:prose-base max-w-none overflow-x-auto break-words">
                <Markdown remarkPlugins={[remarkGfm]}>{lesson.body}</Markdown>
              </div>

              <QuickCheckSection items={quickChecks} />

              {completeMutation.isError ? (
                <Alert variant="error">
                  {extractApiErrorMessage(
                    completeMutation.error,
                    "Không thể cập nhật trạng thái hoàn thành."
                  )}
                </Alert>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 pt-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    size="sm"
                    disabled={isCompleted || completeMutation.isPending}
                    isLoading={completeMutation.isPending}
                    onClick={() => completeMutation.mutate()}
                  >
                    {isCompleted ? "Đã hoàn thành" : "Đánh dấu hoàn thành"}
                  </Button>
                  <LinkButton
                    to={`/practice?skill=${lesson.skill.id}`}
                    variant="outline"
                    size="sm"
                  >
                    Luyện tập chuyên đề này
                  </LinkButton>
                </div>

                {nextLesson ? (
                  <LinkButton
                    to={`/lessons/${nextLesson.id}`}
                    variant="ghost"
                    size="sm"
                  >
                    <span>Bài tiếp theo</span>
                    <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                  </LinkButton>
                ) : null}
              </div>
            </div>
          </Card>
        </div>

        {/* Cột bên: Danh sách chương trình học */}
        <aside className="lg:col-span-4">
          <div className="sticky top-20 rounded-2xl border border-slate-200 bg-white">
            <div className="border-b border-slate-100 px-4 py-3">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                Danh sách bài học
              </h2>
            </div>
            <ul className="max-h-[70vh] divide-y divide-slate-100 overflow-y-auto p-2">
              {flatLessons.map((item, idx) => {
                const isCurrent = item.id === lesson.id;
                const isDone = item.progress.status === "completed";
                return (
                  <li key={item.id}>
                    <Link
                      to={`/lessons/${item.id}`}
                      className={`flex items-start gap-2.5 rounded-lg px-3 py-2 text-xs transition-colors ${
                        isCurrent
                          ? "bg-indigo-50 font-semibold text-indigo-700"
                          : "text-slate-700 hover:bg-slate-50"
                      }`}
                    >
                      {isDone ? (
                        <CheckCircle2
                          className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-500"
                          aria-hidden="true"
                        />
                      ) : (
                        <span className="mt-0.5 font-mono text-[11px] text-slate-400 tabular-nums">
                          {String(idx + 1).padStart(2, "0")}
                        </span>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate">{item.title}</p>
                        <p className="mt-0.5 truncate text-[11px] font-normal text-slate-400">
                          {item.skillName}
                        </p>
                      </div>
                    </Link>
                  </li>
                );
              })}
            </ul>
          </div>
        </aside>
      </div>
    </div>
  );
}

export function LessonDetail() {
  const { id } = useParams<{ id: string }>();
  const lessonId = parsePositiveLessonId(id);

  if (lessonId === null) {
    return (
      <LessonNotFoundCard message="Đường dẫn bài giảng không hợp lệ hoặc không tồn tại." />
    );
  }

  return <LessonDetailView key={lessonId} lessonId={lessonId} />;
}
