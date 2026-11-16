import { Navigate, Outlet, useLocation } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";
import { useAuth } from "./useAuth";

export function ProtectedRoute() {
  const location = useLocation();
  const {
    isAuthenticated,
    isLoading,
    isError,
    error,
    sessionEndReason,
    refetchUser,
    logout,
  } = useAuth();

  if (isLoading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <Card className="w-full max-w-md">
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <Spinner size="lg" className="text-indigo-600" />
            <p className="text-sm font-medium text-slate-700">
              Đang kiểm tra phiên đăng nhập...
            </p>
          </div>
        </Card>
      </div>
    );
  }

  if (isError && !isAuthenticated) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 px-4">
        <Card
          title="Không thể xác thực phiên làm việc"
          description="Máy chủ tạm thời không phản hồi hoặc đang bảo trì."
          className="w-full max-w-md"
        >
          <div className="space-y-4">
            <Alert variant="error">
              {extractApiErrorMessage(
                error,
                "Không thể tải thông tin tài khoản. Vui lòng thử lại."
              )}
            </Alert>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void refetchUser()} className="flex-1">
                Thử lại
              </Button>
              <Button variant="outline" onClick={logout} className="flex-1">
                Đăng xuất
              </Button>
            </div>
          </div>
        </Card>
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
