import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useNavigate } from "react-router-dom";
import { login, register } from "../api/auth";
import { extractApiErrorMessage } from "../api/errors";
import { useAuth } from "../auth/useAuth";
import {
  Checkbox,
  FormError,
  FormHeading,
  GoogleButton,
  PasswordField,
  SubmitButton,
  TextField,
} from "../components/AuthForm";
import { IconArrowRight } from "../components/Icons";
import { AuthLayout } from "../layouts/AuthLayout";

export function RegisterPage() {
  const { isAuthenticated, completeLogin } = useAuth();
  const navigate = useNavigate();

  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);

  const mutation = useMutation({
    mutationFn: async () => {
      await register({ full_name: fullName, email, password });
      return login({ email, password });
    },
    onSuccess: (token) => {
      completeLogin(token.access_token, true);
      navigate("/", { replace: true });
    },
  });

  if (isAuthenticated) {
    return <Navigate to="/" replace />;
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (password.length < 8 || !/\d/.test(password)) {
      setLocalError("Mật khẩu cần ít nhất 8 ký tự và có ít nhất một chữ số.");
      return;
    }
    if (!agreed) {
      setLocalError("Bạn cần đồng ý với Điều khoản dịch vụ và Chính sách bảo mật.");
      return;
    }
    setLocalError(null);
    mutation.mutate();
  };

  const error =
    localError ??
    (mutation.isError
      ? extractApiErrorMessage(mutation.error, "Không tạo được tài khoản.")
      : null);

  return (
    <AuthLayout
      initialSlide={1}
      topRight={
        <>
          Đã có tài khoản?
          <Link
            to="/login"
            className="ml-4 inline-flex items-center gap-1 font-medium text-brand-ink hover:text-brand-deep"
          >
            Đăng nhập <IconArrowRight size={14} />
          </Link>
        </>
      }
    >
      <FormHeading
        eyebrow="Bắt đầu chương mới"
        title="Mở lối cho tiềm năng."
        subtitle="Tạo tài khoản. Xây lộ trình của riêng bạn."
      />
      <div className="mt-8">
        <GoogleButton label="Đăng ký với Google" />
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-6">
        <FormError message={error} />
        <TextField
          label="Họ và tên"
          autoComplete="name"
          placeholder="Họ và tên của bạn"
          required
          maxLength={100}
          value={fullName}
          onChange={(e) => setFullName(e.target.value)}
        />
        <TextField
          label="Địa chỉ email"
          type="email"
          autoComplete="email"
          placeholder="ban@vidu.com"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
        <PasswordField
          label="Mật khẩu"
          autoComplete="new-password"
          placeholder="Tạo mật khẩu"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          hint={
            <p className="mt-3 text-[12px] text-muted">
              Ít nhất 8 ký tự, có ít nhất một chữ số.
            </p>
          }
        />
        <Checkbox checked={agreed} onChange={setAgreed}>
          Tôi đồng ý với <span className="text-brand-ink">Điều khoản dịch vụ</span> và{" "}
          <span className="text-brand-ink">Chính sách bảo mật</span>.
        </Checkbox>
        <div className="mt-2">
          <SubmitButton loading={mutation.isPending}>Tạo tài khoản</SubmitButton>
        </div>
      </form>
    </AuthLayout>
  );
}
