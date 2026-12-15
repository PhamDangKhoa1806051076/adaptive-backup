import { Navigate, Outlet, useLocation } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { Logo } from "../components/Logo";
import { useAuth } from "./useAuth";

export function ProtectedRoute() {
  const location = useLocation();
  const { isAuthenticated, isLoading, isError, error, sessionEndReason, refetchUser, logout } =
    useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-5 bg-page">
        <Logo />
        <p className="text-[14px] text-muted">Đang kiểm tra phiên đăng nhập…</p>
      </div>
    );
  }

  if (isError && !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-page px-4">
        <div className="w-full max-w-md rounded-[22px] bg-white px-7 py-8 text-center">
          <Logo />
          <h1 className="mt-6 text-[20px] font-medium text-ink">Không xác thực được phiên</h1>
          <p className="mt-2 text-[14px] text-muted">
            {extractApiErrorMessage(error, "Không tải được thông tin tài khoản. Vui lòng thử lại.")}
          </p>
          <div className="mt-6 flex gap-3">
            <button
              type="button"
              onClick={() => void refetchUser()}
              className="h-11 flex-1 rounded-full bg-ink text-[14px] font-medium text-white"
            >
              Thử lại
            </button>
            <button
              type="button"
              onClick={logout}
              className="h-11 flex-1 rounded-full border border-field text-[14px] font-medium text-ink"
            >
              Đăng xuất
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    // Sau khi tự đăng xuất thì không nhớ trang cũ, để người đăng nhập tiếp theo
    // không bị đưa tới trang của người trước.
    const state = sessionEndReason === "logout" ? undefined : { from: location };
    return <Navigate to="/login" state={state} replace />;
  }

  return <Outlet />;
}
