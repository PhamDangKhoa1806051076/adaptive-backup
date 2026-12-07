import { useMutation } from "@tanstack/react-query";
import { useState, type FormEvent } from "react";
import { Link, Navigate, useLocation, useNavigate, type Location } from "react-router-dom";
import { login } from "../api/auth";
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

export function LoginPage() {
  const { isAuthenticated, completeLogin, sessionEndReason } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: Location } | null)?.from;
  const target = from ? `${from.pathname}${from.search}` : "/";

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);

  const mutation = useMutation({
    mutationFn: login,
    onSuccess: (token) => {
      completeLogin(token.access_token, remember);
      navigate(target, { replace: true });
    },
  });

  if (isAuthenticated) {
    return <Navigate to={target} replace />;
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    mutation.mutate({ email, password });
  };

  const error = mutation.isError
    ? extractApiErrorMessage(mutation.error, "Đăng nhập không thành công.")
    : sessionEndReason === "expired"
      ? "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại."
      : null;

  return (
    <AuthLayout
      initialSlide={0}
      topRight={
        <>
          Mới dùng luma?
          <Link
            to="/register"
            className="ml-4 inline-flex items-center gap-1 font-medium text-brand-ink hover:text-brand-deep"
          >
            Tạo tài khoản <IconArrowRight size={14} />
          </Link>
        </>
      }
    >
      <FormHeading
        eyebrow="Chào mừng trở lại"
        title="Tiếp tục từ chỗ bạn dừng."
        subtitle="Bước tiến tiếp theo đang chờ bạn."
      />
      <div className="mt-10">
        <GoogleButton label="Tiếp tục với Google" />
      </div>

      <form onSubmit={onSubmit} className="flex flex-col gap-7">
        <FormError message={error} />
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
          autoComplete="current-password"
          placeholder="Nhập mật khẩu"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
        <div className="-mt-1 flex items-center justify-between gap-4">
          <Checkbox checked={remember} onChange={setRemember}>
            Ghi nhớ đăng nhập
          </Checkbox>
          <span title="Chưa hỗ trợ" className="cursor-not-allowed text-[13px] text-brand-ink/70">
            Quên mật khẩu?
          </span>
        </div>
        <div className="mt-2">
          <SubmitButton loading={mutation.isPending}>Đăng nhập</SubmitButton>
        </div>
      </form>

      <Link
        to="/tuyen-sinh"
        className="mt-8 flex items-center justify-between gap-3 rounded-[18px] border border-brand/20 bg-brand-soft/70 px-4 py-3 text-[13px] text-brand-ink transition hover:border-brand/40 hover:bg-brand-soft"
      >
        <span>
          <span className="font-semibold">Tư vấn tuyển sinh</span>
          <span className="block text-[12px] text-muted">
            Chưa là sinh viên? Xem ngành, đối chiếu điểm, hỏi AI, không cần đăng nhập.
          </span>
        </span>
        <IconArrowRight size={16} />
      </Link>

      <div className="mt-10 text-center text-[13px] text-muted">
        <p>Học qua tổ chức của bạn?</p>
        <p title="Chưa hỗ trợ" className="mt-3 cursor-not-allowed text-brand-ink/70">
          Đăng nhập bằng SSO
        </p>
      </div>
    </AuthLayout>
  );
}
