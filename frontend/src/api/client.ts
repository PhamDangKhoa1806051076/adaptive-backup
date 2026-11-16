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

export function getAccessToken(): string | null {
  try {
    return window.localStorage.getItem(ACCESS_TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setAccessToken(token: string): void {
  try {
    window.localStorage.setItem(ACCESS_TOKEN_KEY, token);
  } catch {
    // Trình duyệt chặn storage: phiên sẽ không được lưu, request /auth/me trả 401 và
    // người dùng được đưa về trang đăng nhập thay vì ứng dụng bị crash.
  }
}

export function clearAccessToken(): void {
  try {
    window.localStorage.removeItem(ACCESS_TOKEN_KEY);
  } catch {
    // Ignore storage access errors when clearing stale tokens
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
