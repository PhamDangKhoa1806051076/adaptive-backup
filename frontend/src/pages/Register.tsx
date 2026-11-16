import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import * as authApi from "../api/auth";
import { extractApiErrorMessage } from "../api/errors";
import type { RegisterRequest, UserOut } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Input } from "../components/ui/Input";
import { Spinner } from "../components/ui/Spinner";
import { AuthLayout } from "../layouts/AuthLayout";

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const utf8Encoder = new TextEncoder();

interface RegisterFieldErrors {
  fullName?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
}

export function Register() {
  const navigate = useNavigate();
  const { isAuthenticated, isLoading: isAuthLoading } = useAuth();

  const [fullName, setFullName] = useState<string>("");
  const [email, setEmail] = useState<string>("");
  const [password, setPassword] = useState<string>("");
  const [confirmPassword, setConfirmPassword] = useState<string>("");
  const [fieldErrors, setFieldErrors] = useState<RegisterFieldErrors>({});

  const registerMutation = useMutation<UserOut, unknown, RegisterRequest>({
    mutationFn: authApi.register,
    onSuccess: (createdUser) => {
      navigate("/login", {
        replace: true,
        state: {
          registeredEmail: createdUser.email,
          successMessage:
            "Đăng ký tài khoản thành công! Vui lòng đăng nhập để tiếp tục.",
        },
      });
    },
  });

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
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
    const nextErrors: RegisterFieldErrors = {};
    const trimmedName = fullName.trim();
    const trimmedEmail = email.trim();
    const passwordByteLength = utf8Encoder.encode(password).length;

    if (trimmedName.length === 0) {
      nextErrors.fullName = "Vui lòng nhập họ và tên.";
    } else if (trimmedName.length > 100) {
      nextErrors.fullName = "Họ và tên không được vượt quá 100 ký tự.";
    }

    if (trimmedEmail.length === 0) {
      nextErrors.email = "Vui lòng nhập email.";
    } else if (!EMAIL_PATTERN.test(trimmedEmail)) {
      nextErrors.email = "Email không đúng định dạng.";
    }

    if (password.length === 0) {
      nextErrors.password = "Vui lòng nhập mật khẩu.";
    } else if (password.length < 8) {
      nextErrors.password = "Mật khẩu phải có ít nhất 8 ký tự.";
    } else if (passwordByteLength > 72) {
      nextErrors.password =
        "Mật khẩu không được vượt quá 72 byte UTF-8 (khoảng 72 ký tự ASCII).";
    }

    if (confirmPassword.length === 0) {
      nextErrors.confirmPassword = "Vui lòng xác nhận mật khẩu.";
    } else if (confirmPassword !== password) {
      nextErrors.confirmPassword = "Mật khẩu xác nhận không khớp.";
    }

    setFieldErrors(nextErrors);
    return Object.keys(nextErrors).length === 0;
  };

  const handleSubmit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    registerMutation.reset();

    if (!validateForm()) {
      return;
    }

    registerMutation.mutate({
      full_name: fullName.trim(),
      email: email.trim(),
      password,
    });
  };

  return (
    <AuthLayout>
      <Card
        title="Tạo tài khoản mới"
        description="Đăng ký tài khoản học viên trên hệ thống Adaptive Edu."
      >
        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {registerMutation.isError ? (
            <Alert variant="error">
              {extractApiErrorMessage(
                registerMutation.error,
                "Đăng ký thất bại. Vui lòng thử lại."
              )}
            </Alert>
          ) : null}

          <Input
            label="Họ và tên"
            type="text"
            name="full_name"
            autoComplete="name"
            placeholder="Nguyễn Văn A"
            required
            value={fullName}
            disabled={registerMutation.isPending}
            helperText="Từ 1 đến 100 ký tự."
            error={fieldErrors.fullName}
            onChange={(event) => {
              setFullName(event.target.value);
              if (fieldErrors.fullName) {
                setFieldErrors((prev) => ({ ...prev, fullName: undefined }));
              }
              if (registerMutation.isError) {
                registerMutation.reset();
              }
            }}
          />

          <Input
            label="Email"
            type="email"
            name="email"
            autoComplete="email"
            placeholder="hocvien@example.com"
            required
            value={email}
            disabled={registerMutation.isPending}
            error={fieldErrors.email}
            onChange={(event) => {
              setEmail(event.target.value);
              if (fieldErrors.email) {
                setFieldErrors((prev) => ({ ...prev, email: undefined }));
              }
              if (registerMutation.isError) {
                registerMutation.reset();
              }
            }}
          />

          <Input
            label="Mật khẩu"
            type="password"
            name="password"
            autoComplete="new-password"
            placeholder="Tối thiểu 8 ký tự"
            required
            value={password}
            disabled={registerMutation.isPending}
            helperText="Từ 8 ký tự đến tối đa 72 byte UTF-8."
            error={fieldErrors.password}
            onChange={(event) => {
              setPassword(event.target.value);
              if (fieldErrors.password) {
                setFieldErrors((prev) => ({ ...prev, password: undefined }));
              }
              if (registerMutation.isError) {
                registerMutation.reset();
              }
            }}
          />

          <Input
            label="Xác nhận mật khẩu"
            type="password"
            name="confirm_password"
            autoComplete="new-password"
            placeholder="Nhập lại mật khẩu"
            required
            value={confirmPassword}
            disabled={registerMutation.isPending}
            error={fieldErrors.confirmPassword}
            onChange={(event) => {
              setConfirmPassword(event.target.value);
              if (fieldErrors.confirmPassword) {
                setFieldErrors((prev) => ({
                  ...prev,
                  confirmPassword: undefined,
                }));
              }
              if (registerMutation.isError) {
                registerMutation.reset();
              }
            }}
          />

          <Button
            type="submit"
            fullWidth
            isLoading={registerMutation.isPending}
            loadingText="Đang tạo tài khoản..."
          >
            Đăng ký
          </Button>
        </form>

        <p className="mt-6 text-center text-sm text-slate-600">
          Đã có tài khoản?{" "}
          <Link
            to="/login"
            className="font-semibold text-indigo-600 hover:text-indigo-500"
          >
            Đăng nhập
          </Link>
        </p>
      </Card>
    </AuthLayout>
  );
}
