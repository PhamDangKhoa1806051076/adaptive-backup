/// <reference types="youtube" />

import { useEffect, useRef, useState } from "react";
import type {
  LessonProgressIn,
  LessonProgressOut,
  LessonProgressRecordOut,
  LessonVideoOut,
} from "../../api/types";
import { loadYouTubeApi } from "../../lib/youtube";
import { Alert } from "../ui/Alert";

const SEEK_CHECK_INTERVAL_MS = 1_000;
const HEARTBEAT_VIDEO_SEC = 10;
const SEEK_THRESHOLD_PLAYING_SEC = 2.5;
const SEEK_THRESHOLD_PAUSED_SEC = 2;
const MAX_POSITION_SEC = 86_400;

interface PositionSample {
  positionSec: number;
  timestampMs: number;
}

interface LessonVideoPlayerProps {
  lessonId: number;
  video: LessonVideoOut;
  initialProgress: LessonProgressOut;
  onRecordProgress: (
    payload: LessonProgressIn
  ) => Promise<LessonProgressRecordOut>;
}

function computeStartPositionSec(
  durationSec: number,
  progress: LessonProgressOut
): number {
  const restartThreshold = Math.max(
    durationSec - 5,
    Math.floor(durationSec * 0.95)
  );
  if (
    progress.status === "completed" &&
    progress.last_position_sec >= restartThreshold
  ) {
    return 0;
  }
  return Math.max(
    0,
    Math.min(durationSec, Math.floor(progress.last_position_sec))
  );
}

function toPayloadPositionSec(rawSeconds: number): number {
  if (!Number.isFinite(rawSeconds) || rawSeconds < 0) {
    return 0;
  }
  return Math.min(MAX_POSITION_SEC, Math.floor(rawSeconds));
}

export function LessonVideoPlayer({
  lessonId,
  video,
  initialProgress,
  onRecordProgress,
}: LessonVideoPlayerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const onRecordProgressRef = useRef(onRecordProgress);
  const initialProgressRef = useRef(initialProgress);
  const videoDurationRef = useRef(video.duration_sec);
  const [loadError, setLoadError] = useState<string | null>(null);

  useEffect(() => {
    onRecordProgressRef.current = onRecordProgress;
  }, [onRecordProgress]);

  useEffect(() => {
    initialProgressRef.current = initialProgress;
  }, [initialProgress]);

  useEffect(() => {
    videoDurationRef.current = video.duration_sec;
  }, [video.duration_sec]);

  useEffect(() => {
    const containerEl = containerRef.current;
    if (!containerEl) {
      return undefined;
    }

    let isDisposed = false;
    let isPlayerReady = false;
    let player: YT.Player | null = null;
    let heartbeatTimer: number | null = null;
    let isPlaying = false;
    let lastPlayPauseEvent: "play" | "pause" | null = null;
    let lastSample: PositionSample | null = null;
    let videoSecSinceHeartbeat = 0;

    const clearHeartbeatTimer = () => {
      if (heartbeatTimer !== null) {
        window.clearInterval(heartbeatTimer);
        heartbeatTimer = null;
      }
    };

    const sendProgress = (
      eventName: LessonProgressIn["event"],
      rawPositionSec: number
    ) => {
      void onRecordProgressRef
        .current({
          event: eventName,
          position_sec: toPayloadPositionSec(rawPositionSec),
        })
        .catch(() => {
          // Silently ignore playback tracking network errors (including heartbeat & teardown).
        });
    };

    const getSafeCurrentTime = (): number => {
      if (!player || !isPlayerReady) {
        return lastSample?.positionSec ?? 0;
      }
      try {
        const currentTime = player.getCurrentTime();
        return Number.isFinite(currentTime) && currentTime >= 0
          ? currentTime
          : 0;
      } catch {
        return lastSample?.positionSec ?? 0;
      }
    };

    const getSafePlaybackRate = (): number => {
      if (!player || !isPlayerReady) {
        return 1;
      }
      try {
        const rate = player.getPlaybackRate();
        return Number.isFinite(rate) && rate > 0 ? rate : 1;
      } catch {
        return 1;
      }
    };

    const sampleAndCheckSeek = (): {
      currentPos: number;
      didSeek: boolean;
    } => {
      const currentPos = getSafeCurrentTime();
      const nowMs = Date.now();
      let didSeek = false;
      if (lastSample !== null) {
        const elapsedSec = Math.max(0, (nowMs - lastSample.timestampMs) / 1000);
        const videoDeltaSec = isPlaying
          ? elapsedSec * getSafePlaybackRate()
          : 0;
        const expectedPos = lastSample.positionSec + videoDeltaSec;
        const threshold = isPlaying
          ? SEEK_THRESHOLD_PLAYING_SEC
          : SEEK_THRESHOLD_PAUSED_SEC;
        if (Math.abs(currentPos - expectedPos) > threshold) {
          didSeek = true;
          videoSecSinceHeartbeat = 0;
          sendProgress("seek", currentPos);
        } else if (isPlaying) {
          videoSecSinceHeartbeat += videoDeltaSec;
        }
      }
      lastSample = { positionSec: currentPos, timestampMs: nowMs };
      return { currentPos, didSeek };
    };

    const startHeartbeatTimer = () => {
      clearHeartbeatTimer();
      videoSecSinceHeartbeat = 0;
      heartbeatTimer = window.setInterval(() => {
        if (isDisposed || !isPlayerReady || !isPlaying) {
          return;
        }
        const { currentPos, didSeek } = sampleAndCheckSeek();
        if (!didSeek && videoSecSinceHeartbeat >= HEARTBEAT_VIDEO_SEC) {
          videoSecSinceHeartbeat = 0;
          sendProgress("heartbeat", currentPos);
        }
      }, SEEK_CHECK_INTERVAL_MS);
    };

    const startSec = computeStartPositionSec(
      videoDurationRef.current,
      initialProgressRef.current
    );

    void loadYouTubeApi()
      .then((YTNamespace) => {
        if (isDisposed || !containerRef.current) {
          return;
        }
        setLoadError(null);
        containerEl.innerHTML = "";
        const mountTarget = document.createElement("div");
        mountTarget.className = "h-full w-full";
        containerEl.appendChild(mountTarget);

        player = new YTNamespace.Player(mountTarget, {
          width: "100%",
          height: "100%",
          videoId: video.id,
          playerVars: {
            start: startSec,
            rel: 0,
            playsinline: 1,
          },
          events: {
            onReady: () => {
              if (isDisposed) {
                return;
              }
              isPlayerReady = true;
              const readyTime = getSafeCurrentTime();
              lastSample = {
                positionSec: readyTime > 0 ? readyTime : startSec,
                timestampMs: Date.now(),
              };
            },
            onPlaybackRateChange: () => {
              if (isDisposed || !isPlayerReady) {
                return;
              }
              sampleAndCheckSeek();
            },
            onStateChange: (event) => {
              if (isDisposed || !isPlayerReady) {
                return;
              }
              if (event.data === YTNamespace.PlayerState.BUFFERING) {
                clearHeartbeatTimer();
                sampleAndCheckSeek();
                isPlaying = false;
                return;
              }
              if (event.data === YTNamespace.PlayerState.PLAYING) {
                const { currentPos } = sampleAndCheckSeek();
                isPlaying = true;
                if (lastPlayPauseEvent !== "play") {
                  lastPlayPauseEvent = "play";
                  sendProgress("play", currentPos);
                }
                startHeartbeatTimer();
                return;
              }
              if (event.data === YTNamespace.PlayerState.PAUSED) {
                clearHeartbeatTimer();
                const { currentPos } = sampleAndCheckSeek();
                isPlaying = false;
                if (lastPlayPauseEvent === "play") {
                  lastPlayPauseEvent = "pause";
                  sendProgress("pause", currentPos);
                }
                return;
              }
              if (event.data === YTNamespace.PlayerState.ENDED) {
                clearHeartbeatTimer();
                const { currentPos } = sampleAndCheckSeek();
                isPlaying = false;
                lastPlayPauseEvent = null;
                sendProgress("ended", currentPos);
              }
            },
          },
        });
      })
      .catch(() => {
        if (isDisposed) {
          return;
        }
        setLoadError(
          "Không thể tải trình phát video YouTube. Vui lòng kiểm tra kết nối mạng hoặc thử tải lại trang."
        );
      });

    return () => {
      isDisposed = true;
      clearHeartbeatTimer();
      isPlaying = false;

      if (player && isPlayerReady && lastPlayPauseEvent === "play") {
        lastPlayPauseEvent = "pause";
        sendProgress("pause", getSafeCurrentTime());
      }

      if (player) {
        try {
          player.destroy();
        } catch {
          // Ignore destroy errors during teardown.
        }
        player = null;
      }

      containerEl.innerHTML = "";
    };
  }, [lessonId, video.id]);

  return (
    <div className="space-y-2">
      {loadError ? (
        <Alert variant="error" title="Không thể tải trình phát video">
          {loadError}
        </Alert>
      ) : (
        <div className="aspect-video w-full overflow-hidden rounded-xl bg-slate-900">
          <div ref={containerRef} className="h-full w-full" />
        </div>
      )}
      <p className="break-words text-xs text-slate-500">{`Nguồn: ${video.source}`}</p>
    </div>
  );
}
