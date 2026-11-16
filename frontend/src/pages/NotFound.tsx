import { extractApiErrorMessage } from "../api/errors";
import { useAuth } from "../auth/useAuth";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { LinkButton } from "../components/ui/LinkButton";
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
              <LinkButton to="/login" variant="outline" className="flex-1">
                Đến trang đăng nhập
              </LinkButton>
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
            <LinkButton to={targetPath}>{targetLabel}</LinkButton>
          </div>
        </div>
      </Card>
    </AuthLayout>
  );
}
