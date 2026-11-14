import axios from "axios";
import { apiClient } from "./client";
import type {
  ApiErrorBody,
  LoginRequest,
  RegisterRequest,
  TokenOut,
  UserOut,
  ValidationErrorItem,
} from "./types";

function formatValidationError(item: ValidationErrorItem): string {
  const field = item.loc[item.loc.length - 1];
  if (field === "email") {
    return "Email không đúng định dạng.";
  }
  if (field === "password") {
    if (item.msg.includes("72")) {
      return "Mật khẩu không được vượt quá 72 byte UTF-8.";
    }
    if (item.type === "string_too_short") {
      return "Mật khẩu phải có ít nhất 8 ký tự.";
    }
    return "Mật khẩu không hợp lệ.";
  }
  if (field === "full_name") {
    if (item.type === "string_too_short") {
      return "Họ và tên không được để trống.";
    }
    if (item.type === "string_too_long") {
      return "Họ và tên không được vượt quá 100 ký tự.";
    }
    return "Họ và tên không hợp lệ.";
  }
  return item.msg || "Dữ liệu gửi lên không hợp lệ.";
}

export async function register(payload: RegisterRequest): Promise<UserOut> {
  const response = await apiClient.post<UserOut>("/auth/register", {
    email: payload.email.trim(),
    password: payload.password,
    full_name: payload.full_name.trim(),
  });
  return response.data;
}

export async function login(payload: LoginRequest): Promise<TokenOut> {
  const form = new URLSearchParams();
  form.set("username", payload.email.trim());
  form.set("password", payload.password);

  const response = await apiClient.post<TokenOut>("/auth/login", form, {
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
  });
  return response.data;
}

export async function getMe(): Promise<UserOut> {
  const response = await apiClient.get<UserOut>("/auth/me");
  return response.data;
}

export function extractApiErrorMessage(
  error: unknown,
  fallback: string
): string {
  if (!axios.isAxiosError<ApiErrorBody>(error)) {
    return fallback;
  }

  if (!error.response) {
    return "Không thể kết nối đến máy chủ. Vui lòng kiểm tra kết nối mạng hoặc thử lại sau.";
  }

  const detail = error.response.data?.detail;
  if (typeof detail === "string" && detail.trim().length > 0) {
    if (detail === "Not authenticated") {
      return "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.";
    }
    return detail;
  }

  if (Array.isArray(detail) && detail.length > 0) {
    const firstIssue = detail[0];
    if (firstIssue) {
      return formatValidationError(firstIssue);
    }
  }

  if (error.response.status >= 500) {
    return "Hệ thống đang gặp sự cố. Vui lòng thử lại sau.";
  }

  return fallback;
}
