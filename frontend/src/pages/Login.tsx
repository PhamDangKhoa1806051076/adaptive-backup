import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate } from "react-router-dom";
import * as authApi from "../api/auth";
import { extractApiErrorMessage } from "../api/errors";
import type { LoginRequest, TokenOut } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Spinner } from "../components/ui/Spinner";
import { AuthLayout } from "../layouts/AuthLayout";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface LoginLocationState {
  registeredEmail?: string;
  successMessage?: string;
  fromPath?: string;
}

interface LoginFieldErrors {
  email?: string;
  password?: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function parseLocationState(state: unknown): LoginLocationState {
  if (!isRecord(state)) {
    return {};
  }

  const registeredEmail =
    typeof state.registeredEmail === "string"
      ? state.registeredEmail
      : undefined;
  const successMessage =
    typeof state.successMessage === "string" ? state.successMessage : undefined;

  let fromPath: string | undefined;
  if (isRecord(state.from) && typeof state.from.pathname === "string") {
    const search = typeof state.from.search === "string" ? state.from.search : "";
    const hash = typeof state.from.hash === "string" ? state.from.hash : "";
    fromPath = `${state.from.pathname}${search}${hash}`;
  }

  return { registeredEmail, successMessage, fromPath };
}

export function Login() {
  const location = useLocation();
  const navigate = useNavigate();
  const {
    isAuthenticated,
    isLoading: isAuthLoading,
    isError: isAuthError,
    error: authError,
    sessionEndReason,
    refetchUser,
    logout,
    completeLogin,
  } = useAuth();

  const locationState = parseLocationState(location.state);
  const fromPathname = locationState.fromPath?.split(/[?#]/)[0];
  const redirectPath =
    locationState.fromPath &&
    fromPathname !== "/login" &&
    fromPathname !== "/register"
      ? locationState.fromPath
      : "/";

  const [email, setEmail] = useState<string>(
    () => locationState.registeredEmail ?? ""
  );
  const [password, setPassword] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<LoginFieldErrors>({});

  const loginMutation = useMutation<TokenOut, unknown, LoginRequest>({
    mutationFn: authApi.login,
    onSuccess: (data) => {
      completeLogin(data.access_token);
      navigate(redirectPath, { replace: true });
    },
  });

  if (isAuthenticated) {
    return <Navigate to={redirectPath} replace />;
  }

  if (isAuthLoading) {
    return (
      <AuthLayout>
        <Card>
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <Spinner size="lg" className="text-indigo-600" />
            <p className="text-sm font-medium text-slate-700">
              Đang kiểm tra phiên đăng nhập...
            </p>
          </div>
        </Card>
      </AuthLayout>
    );
  }

  const validateForm = (): boolean => {
    const nextErrors: LoginFieldErrors = {};
    const trimmedEmail = email.trim();

    if (trimmedEmail.length === 0) {
      nextErrors.email = "Vui lòng nhập email.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Email không đúng định dạng.";
    }

    if (password.length === 0) {
      nextErrors.password = "Vui lòng nhập mật khẩu.";
    }

    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    loginMutation.reset();

    if (!validateForm()) {
      return;
    }

    loginMutation.mutate({
      email: email.trim(),
      password,
    });
  };

  return (
    <AuthLayout>
      <Card
        title="Đăng nhập"
        description="Đăng nhập bằng tài khoản của bạn để tiếp tục học tập."
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {isAuthError ? (
            <Alert
              variant="error"
              action={
                <div className="flex gap-2">
                  <Button
                    size="sm"
                    variant="outline"
                    onClick={() => void refetchUser()}
                  >
                    Thử lại
                  </Button>
                  <Button size="sm" variant="secondary" onClick={logout}>
                    Xóa phiên
                  </Button>
                </div>
              }
            >
              {extractApiErrorMessage(
                authError,
                "Không thể khôi phục phiên đăng nhập trước đó."
              )}
            </Alert>
          ) : null}

          {sessionEndReason === "expired" && !loginMutation.isError ? (
            <Alert variant="info">
              Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.
            </Alert>
          ) : null}

          {locationState.successMessage && !loginMutation.isError ? (
            <Alert variant="success">{locationState.successMessage}</Alert>
          ) : null}

          {loginMutation.isError ? (
            <Alert variant="error">
              {extractApiErrorMessage(
                loginMutation.error,
                "Đăng nhập thất bại. Vui lòng thử lại."
              )}
            </Alert>
          ) : null}

          <Input
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="hocvien@example.com"
            required
            value={email}
            disabled={loginMutation.isPending}
            error={fieldErrors.email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
              if (loginMutation.isError) {
                loginMutation.reset();
              }
            }}
          />

          <Input
            label="Mật khẩu"
            type="password"
            name="password"
            autoComplete="current-password"
            placeholder="Nhập mật khẩu"
            required
            value={password}
            disabled={loginMutation.isPending}
            error={fieldErrors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }
              if (loginMutation.isError) {
                loginMutation.reset();
              }
            }}
          />

          <Button
            type="submit"
            fullWidth
            isLoading={loginMutation.isPending}
            loadingText="Đang đăng nhập..."
          >
            Đăng nhập
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Chưa có tài khoản?{" "}
          <Link
            to="/register"
            className="font-semibold text-indigo-600 hover:text-indigo-500"
          >
            Đăng ký ngay
          </Link>
        </p>
      </Card>
    </AuthLayout>
  );
}
