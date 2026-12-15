import axios, { type AxiosError } from "axios";

const ACCESS_TOKEN_KEY = "adaptive_access_token";

type UnauthorizedListener = () => void;

const unauthorizedListeners = new Set<UnauthorizedListener>();

function resolveApiBaseUrl(): string {
  const configuredUrl = import.meta.env.VITE_API_URL;
  if (typeof configuredUrl === "string" && configuredUrl.trim().length > 0) {
    return configuredUrl.trim().replace(/\/+$/, "");
  }
  if (import.meta.env.DEV) {
    console.error(
      "Thiếu biến môi trường VITE_API_URL. Tạm sử dụng http://localhost:8000."
    );
    return "http://localhost:8000";
  }
  throw new Error(
    "Thiếu cấu hình VITE_API_URL. Vui lòng thiết lập biến môi trường VITE_API_URL."
  );
}

function extractPathname(url: string): string {
  try {
    return new URL(url, "http://localhost").pathname;
  } catch {
    return url.split("?")[0] ?? url;
  }
}

function isPublicAuthEndpoint(url?: string): boolean {
  if (!url) {
    return false;
  }
  const normalizedPath = extractPathname(url).replace(/\/+$/, "");
  return (
    normalizedPath === "/auth/login" ||
    normalizedPath === "/auth/register" ||
    normalizedPath.endsWith("/auth/login") ||
    normalizedPath.endsWith("/auth/register")
  );
}

function notifyUnauthorized(): void {
  for (const listener of unauthorizedListeners) {
    listener();
  }
}

function storages(): Storage[] {
  try {
    return [window.localStorage, window.sessionStorage];
  } catch {
    return [];
  }
}

export function getAccessToken(): string | null {
  for (const store of storages()) {
    try {
      const token = store.getItem(ACCESS_TOKEN_KEY);
      if (token) {
        return token;
      }
    } catch {
      // Bỏ qua storage bị chặn
    }
  }
  return null;
}

/**
 * Lưu token. remember=true: giữ qua lần mở trình duyệt sau (localStorage);
 * false: chỉ trong tab hiện tại (sessionStorage).
 * Nếu trình duyệt chặn storage, phiên không được lưu, /auth/me trả 401 và
 * người dùng quay về trang đăng nhập thay vì ứng dụng bị crash.
 */
export function setAccessToken(token: string, remember = true): void {
  clearAccessToken();
  try {
    (remember ? window.localStorage : window.sessionStorage).setItem(
      ACCESS_TOKEN_KEY,
      token
    );
  } catch {
    // Bỏ qua storage bị chặn
  }
}

export function clearAccessToken(): void {
  for (const store of storages()) {
    try {
      store.removeItem(ACCESS_TOKEN_KEY);
    } catch {
      // Bỏ qua storage bị chặn
    }
  }
}

export function subscribeUnauthorized(listener: UnauthorizedListener): () => void {
  unauthorizedListeners.add(listener);
  return () => {
    unauthorizedListeners.delete(listener);
  };
}

export const apiClient = axios.create({
  baseURL: resolveApiBaseUrl(),
  headers: {
    Accept: "application/json",
  },
});

apiClient.interceptors.request.use((config) => {
  const token = getAccessToken();
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }
  return config;
});

apiClient.interceptors.response.use(
  (response) => response,
  (error: AxiosError) => {
    if (
      error.response?.status === 401 &&
      !isPublicAuthEndpoint(error.config?.url)
    ) {
      clearAccessToken();
      notifyUnauthorized();
    }
    return Promise.reject(error);
  }
);

/** Giới hạn tối đa mỗi lô sự kiện hành vi gửi lên backend. */
export const MAX_EVENT_BATCH = 50;

/**
 * Gửi sự kiện khi đóng tab hoặc rời trang bằng fetch keepalive (axios không chạy
 * được sau khi trang đóng). Tự chia lô tối đa 50 sự kiện và bỏ qua lỗi mạng.
 */
export function sendEventsOnExit(path: string, events: readonly unknown[]): void {
  const token = getAccessToken();
  if (!token || events.length === 0) {
    return;
  }
  const url = `${apiClient.defaults.baseURL}${path}`;
  for (let i = 0; i < events.length; i += MAX_EVENT_BATCH) {
    const batch = events.slice(i, i + MAX_EVENT_BATCH);
    try {
      void fetch(url, {
        method: "POST",
        keepalive: true,
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ events: batch }),
      }).catch(() => undefined);
    } catch {
      // Trình duyệt không hỗ trợ keepalive: bỏ qua
    }
  }
}
