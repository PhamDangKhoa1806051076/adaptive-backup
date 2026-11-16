import { Link } from "react-router-dom";
import { extractApiErrorMessage } from "../api/errors";
import { useAuth } from "../auth/useAuth";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";
import { AuthLayout } from "../layouts/AuthLayout";

export function NotFound() {
  const { isAuthenticated, isLoading, isError, error, refetchUser } = useAuth();

  if (isLoading) {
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

  if (isError) {
    return (
      <AuthLayout>
        <Card title="404 — Không tìm thấy trang">
          <div className="space-y-4">
            <Alert variant="error">
              {extractApiErrorMessage(
                error,
                "Không thể kiểm tra phiên đăng nhập hiện tại."
              )}
            </Alert>
            <div className="flex flex-wrap gap-3">
              <Button onClick={() => void refetchUser()} className="flex-1">
                Thử lại
              </Button>
              <Link
                to="/login"
                className="inline-flex flex-1 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-sm font-medium text-slate-700 hover:bg-slate-50"
              >
                Đến trang đăng nhập
              </Link>
            </div>
          </div>
        </Card>
      </AuthLayout>
    );
  }

  const targetPath = isAuthenticated ? "/" : "/login";
  const targetLabel = isAuthenticated ? "Về trang chủ" : "Đến trang đăng nhập";

  return (
    <AuthLayout>
      <Card>
        <div className="space-y-4 py-4 text-center">
          <p className="text-5xl font-bold text-indigo-600">404</p>
          <div className="space-y-1">
            <h2 className="text-xl font-semibold text-slate-900">
              Không tìm thấy trang
            </h2>
            <p className="text-sm text-slate-500">
              Trang bạn đang tìm kiếm không tồn tại hoặc đã được di chuyển.
            </p>
          </div>
          <div className="pt-2">
            <Link
              to={targetPath}
              className="inline-flex items-center justify-center rounded-lg bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white shadow-xs transition-colors hover:bg-indigo-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
            >
              {targetLabel}
            </Link>
          </div>
        </div>
      </Card>
    </AuthLayout>
  );
}
