/// <reference types="youtube" />

declare global {
  interface Window {
    YT?: typeof YT;
    onYouTubeIframeAPIReady?: () => void;
  }
}

const YOUTUBE_IFRAME_API_URL = "https://www.youtube.com/iframe_api";

let youtubeApiPromise: Promise<typeof YT> | null = null;

/**
 * Load the YouTube IFrame Player API script at most once and return a singleton promise.
 */
export function loadYouTubeApi(): Promise<typeof YT> {
  if (typeof window === "undefined") {
    return Promise.reject(
      new Error("Trình phát video YouTube chỉ khả dụng trên trình duyệt.")
    );
  }

  if (window.YT?.Player) {
    return Promise.resolve(window.YT);
  }

  if (youtubeApiPromise !== null) {
    return youtubeApiPromise;
  }

  youtubeApiPromise = new Promise<typeof YT>((resolve, reject) => {
    const previousReady = window.onYouTubeIframeAPIReady;

    const cleanupOnError = (scriptElement: HTMLScriptElement | null) => {
      window.onYouTubeIframeAPIReady = previousReady;
      if (scriptElement?.parentNode) {
        scriptElement.parentNode.removeChild(scriptElement);
      }
      youtubeApiPromise = null;
    };

    window.onYouTubeIframeAPIReady = () => {
      if (typeof previousReady === "function") {
        previousReady();
      }
      if (window.YT?.Player) {
        resolve(window.YT);
      } else {
        youtubeApiPromise = null;
        reject(new Error("YouTube IFrame API không khả dụng."));
      }
    };

    const existingScript = document.querySelector<HTMLScriptElement>(
      `script[src="${YOUTUBE_IFRAME_API_URL}"]`
    );

    if (existingScript) {
      existingScript.addEventListener(
        "error",
        () => {
          cleanupOnError(existingScript);
          reject(new Error("Không thể tải trình phát video YouTube."));
        },
        { once: true }
      );
      return;
    }

    const script = document.createElement("script");
    script.src = YOUTUBE_IFRAME_API_URL;
    script.async = true;
    script.addEventListener(
      "error",
      () => {
        cleanupOnError(script);
        reject(new Error("Không thể tải trình phát video YouTube."));
      },
      { once: true }
    );
    document.head.appendChild(script);
  });

  return youtubeApiPromise;
}
