import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Clock,
  FileText,
  Lock,
  Play,
  PlayCircle,
  Target,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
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
import { formatDurationMMSS } from "../lib/format";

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
      <div className="space-y-4 py-8 text-center">
        <p className="font-mono text-5xl font-extrabold text-indigo-600">404</p>
        <div className="space-y-1">
          <h2 className="text-xl font-bold text-slate-900">
            Không tìm thấy bài giảng
          </h2>
          <p className="text-sm text-slate-500">{message}</p>
        </div>
        <div className="pt-2">
          <LinkButton to="/courses">Quay lại Khóa học</LinkButton>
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

  const subjectLessonsQuery = useQuery({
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
      })
      .catch(() => {
        // Opening telemetry should not block lesson viewing.
      });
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
      setCompletionBannerVisible(true);
    },
  });

  if (lessonQuery.isPending) {
    return (
      <Card title="Bài giảng">
        <div className="flex items-center gap-3 py-8 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải nội dung bài giảng...
          </span>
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
      <Card title="Bài giảng">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải bài giảng">
            {extractApiErrorMessage(
              lessonQuery.error,
              "Đã xảy ra lỗi khi tải nội dung bài giảng. Vui lòng thử lại."
            )}
          </Alert>
          <div className="flex flex-wrap gap-3">
            <Button
              onClick={() => void lessonQuery.refetch()}
              isLoading={lessonQuery.isFetching}
              loadingText="Đang thử lại..."
            >
              Thử lại
            </Button>
            <LinkButton to="/courses" variant="outline">
              Quay lại Khóa học
            </LinkButton>
          </div>
        </div>
      </Card>
    );
  }

  const lesson = lessonQuery.data;
  if (!lesson) {
    return (
      <LessonNotFoundCard message="Không tìm thấy dữ liệu của bài giảng này." />
    );
  }

  const isCompleted = lesson.progress.status === "completed";

  // Find current skill group & sibling lessons from subjectLessonsQuery
  const skillGroups = subjectLessonsQuery.data ?? [];
  const currentSkillGroup =
    skillGroups.find((g) => g.skill.id === lesson.skill.id) ?? null;
  const flatCourseLessons = skillGroups.flatMap((g) => g.lessons);
  const currentFlatIndex = flatCourseLessons.findIndex(
    (l) => l.id === lesson.id
  );
  const prevLesson =
    currentFlatIndex > 0 ? flatCourseLessons[currentFlatIndex - 1] : null;
  const nextLesson =
    currentFlatIndex >= 0 && currentFlatIndex < flatCourseLessons.length - 1
      ? flatCourseLessons[currentFlatIndex + 1]
      : null;

  return (
    <div className="space-y-6">
      {/* Top Breadcrumb & Prev/Next Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <LinkButton to="/courses" variant="outline" size="sm">
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Quay lại Khóa học</span>
        </LinkButton>

        <div className="flex items-center gap-2">
          {prevLesson ? (
            <LinkButton
              to={`/lessons/${prevLesson.id}`}
              variant="outline"
              size="sm"
              title={prevLesson.title}
            >
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Bài trước</span>
            </LinkButton>
          ) : null}
          {nextLesson ? (
            <LinkButton
              to={`/lessons/${nextLesson.id}`}
              variant="outline"
              size="sm"
              title={nextLesson.title}
            >
              <span>Bài tiếp theo</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </LinkButton>
          ) : null}
        </div>
      </div>

      {lessonQuery.isError ? (
        <Alert
          variant="error"
          title="Không thể làm mới bài giảng"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void lessonQuery.refetch()}
              isLoading={lessonQuery.isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            lessonQuery.error,
            "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      {completionBannerVisible ? (
        <Alert variant="success">
          Chúc mừng! Bạn đã hoàn thành bài giảng này. Hãy thử sức với bài luyện
          tập kỹ năng để tăng điểm năng lực BKT!
        </Alert>
      ) : null}

      {/* 2-Column Learning Studio */}
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        {/* Main Lesson Column */}
        <div className="space-y-6 lg:col-span-8">
          <Card>
            <div className="space-y-6">
              {/* Lesson Header */}
              <div className="space-y-3 border-b border-slate-100 pb-5">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-bold text-indigo-700 ring-1 ring-inset ring-indigo-500/15">
                    <BookOpen className="h-3.5 w-3.5" aria-hidden="true" />
                    {lesson.skill.name}
                  </span>
                  <span className="rounded-md bg-slate-100 px-2.5 py-1 font-mono text-xs font-bold uppercase tracking-wide text-slate-600 tabular-nums">
                    {`Bài ${lesson.position}`}
                  </span>
                  <LessonStatusBadge status={lesson.progress.status} />
                </div>

                <h1 className="min-w-0 break-words text-xl font-extrabold tracking-tight text-slate-900 sm:text-2xl lg:text-3xl">
                  {lesson.title}
                </h1>
              </div>

              {lesson.prerequisites.length > 0 ? (
                <div className="flex items-start gap-3 rounded-xl border border-amber-200/80 bg-amber-50/70 px-4 py-3 text-sm text-amber-900">
                  <Lock
                    className="mt-0.5 h-4 w-4 shrink-0 text-amber-600"
                    aria-hidden="true"
                  />
                  <p className="break-words">
                    <span className="font-bold">Kiến thức nền tảng nên học trước: </span>
                    {lesson.prerequisites.map((skill) => skill.name).join(", ")}
                  </p>
                </div>
              ) : null}

              {lesson.video !== null ? (
                <div className="rounded-2xl bg-slate-950 p-2 shadow-md sm:p-3">
                  <LessonVideoPlayer
                    key={`${lesson.id}-${lesson.video.id}`}
                    lessonId={lesson.id}
                    video={lesson.video}
                    initialProgress={lesson.progress}
                    onRecordProgress={handleRecordProgress}
                  />
                </div>
              ) : null}

              {/* Markdown Editorial Body */}
              <article className="prose prose-slate max-w-none overflow-x-auto break-words prose-headings:font-extrabold prose-headings:tracking-tight prose-a:text-indigo-600 prose-code:rounded prose-code:bg-slate-100 prose-code:px-1.5 prose-code:py-0.5 prose-code:font-mono prose-code:text-indigo-700 prose-code:before:content-none prose-code:after:content-none prose-pre:rounded-xl prose-pre:bg-slate-900">
                <Markdown remarkPlugins={[remarkGfm]}>{lesson.body}</Markdown>
              </article>

              {completeMutation.isError ? (
                <Alert variant="error">
                  {extractApiErrorMessage(
                    completeMutation.error,
                    "Không thể cập nhật trạng thái hoàn thành bài học."
                  )}
                </Alert>
              ) : null}

              {/* Lesson Footer Action Bar */}
              <div className="flex flex-col gap-3 rounded-2xl border border-slate-200/80 bg-slate-50/70 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-3">
                  <Button
                    variant={isCompleted ? "secondary" : "primary"}
                    disabled={isCompleted || completeMutation.isPending}
                    isLoading={completeMutation.isPending}
                    loadingText="Đang cập nhật..."
                    onClick={() => completeMutation.mutate()}
                  >
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                    <span>
                      {isCompleted ? "Đã hoàn thành bài học" : "Đánh dấu Đã học xong"}
                    </span>
                  </Button>
                  <LinkButton
                    to={`/practice?skill=${lesson.skill.id}`}
                    variant="outline"
                  >
                    <Target
                      className="h-4 w-4 text-indigo-600"
                      aria-hidden="true"
                    />
                    <span>Luyện tập kỹ năng này</span>
                  </LinkButton>
                </div>

                {nextLesson ? (
                  <LinkButton
                    to={`/lessons/${nextLesson.id}`}
                    variant="outline"
                    className="self-start sm:self-center"
                  >
                    <span>Qua bài tiếp theo</span>
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </LinkButton>
                ) : null}
              </div>
            </div>
          </Card>
        </div>

        {/* Right Curriculum Sidebar */}
        <div className="space-y-6 lg:col-span-4">
          <div className="lg:sticky lg:top-22 space-y-6">
            <Card
              title="Bài học trong chuyên đề"
              description={lesson.skill.name}
              noPadding
            >
              {currentSkillGroup && currentSkillGroup.lessons.length > 0 ? (
                <ul className="divide-y divide-slate-100 p-3">
                  {currentSkillGroup.lessons.map((item) => {
                    const isCurrent = item.id === lesson.id;
                    const isItemDone = item.progress.status === "completed";
                    const isItemInProgress =
                      item.progress.status === "in_progress";

                    return (
                      <li key={item.id}>
                        <Link
                          to={`/lessons/${item.id}`}
                          aria-current={isCurrent ? "page" : undefined}
                          className={`flex items-start gap-3 rounded-xl p-3 transition-colors ${
                            isCurrent
                              ? "bg-indigo-50/90 text-indigo-950 ring-1 ring-inset ring-indigo-500/20"
                              : "hover:bg-slate-50"
                          }`}
                        >
                          <div
                            className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-xs font-bold ${
                              isCurrent
                                ? "bg-indigo-600 text-white"
                                : isItemDone
                                  ? "bg-emerald-50 text-emerald-600"
                                  : isItemInProgress
                                    ? "bg-amber-50 text-amber-600"
                                    : "bg-slate-100 text-slate-500"
                            }`}
                          >
                            {isItemDone ? (
                              <CheckCircle2
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            ) : isItemInProgress ? (
                              <PlayCircle
                                className="h-4 w-4"
                                aria-hidden="true"
                              />
                            ) : (
                              <span className="font-mono">{item.position}</span>
                            )}
                          </div>

                          <div className="min-w-0 flex-1 space-y-1">
                            <p
                              className={`text-xs font-bold leading-snug sm:text-sm ${
                                isCurrent
                                  ? "text-indigo-700"
                                  : "text-slate-800"
                              }`}
                            >
                              {`Bài ${item.position}: ${item.title}`}
                            </p>
                            <div className="flex flex-wrap items-center gap-2 text-[11px] text-slate-500">
                              {item.has_video ? (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Play
                                    className="h-2.5 w-2.5 fill-current"
                                    aria-hidden="true"
                                  />
                                  {item.duration_sec !== null
                                    ? formatDurationMMSS(item.duration_sec)
                                    : "Video"}
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1">
                                  <FileText
                                    className="h-3 w-3"
                                    aria-hidden="true"
                                  />
                                  Lý thuyết
                                </span>
                              )}
                              {isCurrent ? (
                                <span className="font-semibold text-indigo-600">
                                  • Đang xem
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <div className="p-5 text-sm text-slate-500">
                  Bạn đang xem bài học thuộc kỹ năng{" "}
                  <span className="font-semibold text-slate-800">
                    {lesson.skill.name}
                  </span>
                  .
                </div>
              )}
            </Card>

            {/* Quick Practice CTA Card */}
            <div className="rounded-2xl border border-indigo-200/80 bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-700 p-5 text-white shadow-md shadow-indigo-950/10">
              <div className="flex items-center gap-2.5">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-white/15">
                  <Target className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wider text-indigo-200">
                    Thực hành ngay
                  </p>
                  <h3 className="text-base font-extrabold text-white">
                    Kiểm tra mức độ hiểu bài
                  </h3>
                </div>
              </div>
              <p className="mt-2.5 text-xs leading-relaxed text-indigo-100">
                Làm bài tập trắc nghiệm cho chuyên đề{" "}
                <strong className="text-white">{lesson.skill.name}</strong> để
                cập nhật điểm năng lực BKT của bạn.
              </p>
              <div className="mt-4">
                <LinkButton
                  to={`/practice?skill=${lesson.skill.id}`}
                  size="sm"
                  fullWidth
                  className="bg-white text-indigo-950 hover:bg-indigo-50"
                >
                  <span>Luyện tập chuyên đề này</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </LinkButton>
              </div>
            </div>

            {lesson.video ? (
              <div className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white px-4 py-3 text-xs text-slate-500">
                <Clock className="h-4 w-4 shrink-0 text-indigo-600" aria-hidden="true" />
                <span>
                  Tiến độ xem video được tự động đồng bộ và hoàn thành khi bạn
                  xem hết bài giảng.
                </span>
              </div>
            ) : null}
          </div>
        </div>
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
