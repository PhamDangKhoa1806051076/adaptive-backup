import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import axios from "axios";
import { useCallback, useEffect, useRef, useState } from "react";
import Markdown from "react-markdown";
import { useParams } from "react-router-dom";
import remarkGfm from "remark-gfm";
import { extractApiErrorMessage } from "../api/errors";
import {
  completeLesson,
  getLesson,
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
      <div className="space-y-4 py-4 text-center">
        <p className="text-4xl font-bold text-indigo-600">404</p>
        <div className="space-y-1">
          <h2 className="text-xl font-semibold text-slate-900">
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
  const openedLessonIdRef = useRef<number | null>(null);
  const [completionBannerVisible, setCompletionBannerVisible] = useState(false);

  const lessonQuery = useQuery({
    queryKey: queryKeys.lesson(lessonId),
    queryFn: () => getLesson(lessonId),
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
        <div className="flex items-center gap-3 py-6 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">Đang tải bài giảng...</span>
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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <LinkButton to="/courses" variant="outline" size="sm">
          ← Quay lại Khóa học
        </LinkButton>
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
        <Alert variant="success">Bạn đã hoàn thành bài này</Alert>
      ) : null}

      <Card>
        <div className="space-y-5">
          <div className="space-y-2 border-b border-slate-100 pb-4">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                {lesson.skill.name}
              </span>
              <span className="text-xs font-semibold uppercase tracking-wide text-slate-500 tabular-nums">
                {`Bài ${lesson.position}`}
              </span>
              <LessonStatusBadge status={lesson.progress.status} />
            </div>

            <h1 className="min-w-0 break-words text-xl font-bold text-slate-900 sm:text-2xl">
              {lesson.title}
            </h1>
          </div>

          {lesson.prerequisites.length > 0 ? (
            <Alert variant="info">
              <p className="break-words">
                {`Nên học trước: ${lesson.prerequisites.map((skill) => skill.name).join(", ")}`}
              </p>
            </Alert>
          ) : null}

          {lesson.video !== null ? (
            <LessonVideoPlayer
              key={`${lesson.id}-${lesson.video.id}`}
              lessonId={lesson.id}
              video={lesson.video}
              initialProgress={lesson.progress}
              onRecordProgress={handleRecordProgress}
            />
          ) : null}

          <div className="prose prose-slate max-w-none overflow-x-auto break-words">
            <Markdown remarkPlugins={[remarkGfm]}>{lesson.body}</Markdown>
          </div>

          {completeMutation.isError ? (
            <Alert variant="error">
              {extractApiErrorMessage(
                completeMutation.error,
                "Không thể cập nhật trạng thái hoàn thành bài học."
              )}
            </Alert>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
            <Button
              disabled={isCompleted || completeMutation.isPending}
              isLoading={completeMutation.isPending}
              loadingText="Đang cập nhật..."
              onClick={() => completeMutation.mutate()}
            >
              {isCompleted ? "Đã hoàn thành" : "Đã học xong"}
            </Button>
            <LinkButton
              to={`/practice?skill=${lesson.skill.id}`}
              variant="outline"
            >
              Luyện tập kỹ năng này
            </LinkButton>
          </div>
        </div>
      </Card>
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
