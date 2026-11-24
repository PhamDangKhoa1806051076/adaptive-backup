/// <reference types="youtube" />
import { useEffect, useRef, useState } from "react";
import type { LessonTracker } from "../hooks/useLessonTracker";

declare global {
  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}

/** Khi đang phát, gửi vị trí mỗi 10 giây (để biết phần đã xem liên tục). */
const HEARTBEAT_MS = 10_000;
/** Vị trí lệch hơn mức này so với dự kiến thì coi là tua. */
const SEEK_TOLERANCE_SEC = 5;

let apiPromise: Promise<typeof YT> | null = null;

function loadYouTubeApi(): Promise<typeof YT> {
  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }
  if (!apiPromise) {
    apiPromise = new Promise((resolve, reject) => {
      const previous = window.onYouTubeIframeAPIReady;
      window.onYouTubeIframeAPIReady = () => {
        previous?.();
        if (window.YT) {
          resolve(window.YT);
        }
      };
      const script = document.createElement("script");
      script.src = "https://www.youtube.com/iframe_api";
      script.async = true;
      script.onerror = () => {
        apiPromise = null;
        script.remove();
        reject(new Error("Không tải được trình phát YouTube"));
      };
      document.head.appendChild(script);
    });
  }
  return apiPromise;
}

interface Props {
  videoId: string;
  title: string;
  durationSec: number;
  /** Vị trí xem tiếp (giây) */
  startSec: number;
  tracker: LessonTracker;
}

/** Trình phát YouTube có ghi hành vi: phát, dừng, tua, xem hết. */
export function YouTubeLessonPlayer({ videoId, title, durationSec, startSec, tracker }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  // Vị trí bắt đầu chỉ dùng lúc tạo trình phát, không tạo lại khi tiến độ đổi
  const startRef = useRef(startSec);
  const [loadFailed, setLoadFailed] = useState(false);

  useEffect(() => {
    let player: YT.Player | null = null;
    let ytApi: typeof YT | null = null;
    let cancelled = false;
    let lastPos = startRef.current;
    let lastTick = Date.now();
    let lastState: number | null = null;

    const position = () => Math.floor(player?.getCurrentTime() ?? 0);

    const heartbeat = window.setInterval(() => {
      if (!player || !ytApi || lastState !== ytApi.PlayerState.PLAYING) {
        return;
      }
      const pos = position();
      const rate = player.getPlaybackRate() || 1;
      const expected = lastPos + ((Date.now() - lastTick) / 1000) * rate;
      if (Math.abs(pos - expected) > SEEK_TOLERANCE_SEC) {
        tracker.track("seek", pos, { from: Math.floor(expected) });
      }
      tracker.track("play", pos);
      lastPos = pos;
      lastTick = Date.now();
    }, HEARTBEAT_MS);

    void loadYouTubeApi()
      .then((api) => {
        if (cancelled || !hostRef.current) {
          return;
        }
        ytApi = api;
        const start = startRef.current < durationSec - 10 ? startRef.current : 0;
        lastPos = start;
        player = new api.Player(hostRef.current, {
          videoId,
          width: "100%",
          height: "100%",
          host: "https://www.youtube-nocookie.com",
          playerVars: { start, rel: 0, playsinline: 1 },
          events: {
            onStateChange: (e: YT.OnStateChangeEvent) => {
              const pos = position();
              if (e.data === api.PlayerState.PLAYING) {
                if (lastState !== api.PlayerState.PLAYING && Math.abs(pos - lastPos) > 3) {
                  tracker.track("seek", pos, { from: lastPos });
                }
                tracker.track("play", pos);
                tracker.setPlaying(true);
                lastPos = pos;
                lastTick = Date.now();
              } else if (e.data === api.PlayerState.PAUSED) {
                tracker.track("pause", pos);
                tracker.setPlaying(false);
                lastPos = pos;
              } else if (e.data === api.PlayerState.ENDED) {
                tracker.track("ended", durationSec);
                tracker.setPlaying(false);
                tracker.flush();
                lastPos = durationSec;
              }
              lastState = e.data;
            },
          },
        });
      })
      .catch(() => {
        if (!cancelled) {
          setLoadFailed(true);
        }
      });

    return () => {
      cancelled = true;
      window.clearInterval(heartbeat);
      tracker.setPlaying(false);
      player?.destroy();
    };
  }, [videoId, durationSec, tracker]);

  if (loadFailed) {
    return (
      <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-[22px] bg-white px-6 text-center">
        <p className="text-[14px] text-muted">
          Không tải được trình phát YouTube (có thể do kết nối mạng hoặc trình chặn nội dung).
        </p>
        <a
          href={`https://www.youtube.com/watch?v=${encodeURIComponent(videoId)}`}
          target="_blank"
          rel="noreferrer"
          className="inline-flex h-[40px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black"
        >
          Mở video trên YouTube
        </a>
      </div>
    );
  }

  return (
    <div className="aspect-video overflow-hidden rounded-[22px] bg-ink" aria-label={`Video: ${title}`}>
      <div ref={hostRef} className="h-full w-full" />
    </div>
  );
}
