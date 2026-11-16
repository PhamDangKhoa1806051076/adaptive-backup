import { apiClient } from "./client";
import type { LoginRequest, RegisterRequest, TokenOut, UserOut } from "./types";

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
