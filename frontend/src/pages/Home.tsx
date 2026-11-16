import { extractApiErrorMessage } from "../api/errors";
import type { UserRole } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Alert } from "../components/ui/Alert";
import { Button } from "../components/ui/Button";
import { Card } from "../components/ui/Card";
import { Spinner } from "../components/ui/Spinner";

const ROLE_LABELS: Record<UserRole, string> = {
  learner: "Học viên",
  admin: "Quản trị viên",
};

function formatCreatedAt(isoDateString: string): string {
  const parsedDate = new Date(isoDateString);
  if (Number.isNaN(parsedDate.getTime())) {
    return isoDateString;
  }
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "long",
    timeStyle: "short",
  }).format(parsedDate);
}

export function Home() {
  const { user, isLoading, isFetching, isError, error, refetchUser } =
    useAuth();

  if (isLoading || (isFetching && !user)) {
    return (
      <Card title="Thông tin tài khoản">
        <div className="flex items-center gap-3 py-6 text-slate-600">
          <Spinner size="md" className="text-indigo-600" />
          <span className="text-sm font-medium">
            Đang tải thông tin người dùng...
          </span>
        </div>
      </Card>
    );
  }

  if (isError && !user) {
    return (
      <Card title="Thông tin tài khoản">
        <div className="space-y-4">
          <Alert variant="error" title="Không thể tải thông tin tài khoản">
            {extractApiErrorMessage(
              error,
              "Đã xảy ra lỗi khi tải thông tin tài khoản. Vui lòng thử lại."
            )}
          </Alert>
          <Button
            onClick={() => void refetchUser()}
            isLoading={isFetching}
            loadingText="Đang thử lại..."
          >
            Thử lại
          </Button>
        </div>
      </Card>
    );
  }

  if (!user) {
    return (
      <Card title="Thông tin tài khoản">
        <Alert variant="info">
          Chưa có dữ liệu tài khoản. Vui lòng làm mới để tải lại thông tin.
        </Alert>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      {isError ? (
        <Alert
          variant="error"
          title="Không thể làm mới thông tin"
          action={
            <Button
              size="sm"
              variant="outline"
              onClick={() => void refetchUser()}
              isLoading={isFetching}
              loadingText="Đang thử..."
            >
              Thử lại
            </Button>
          }
        >
          {extractApiErrorMessage(
            error,
            "Không thể đồng bộ dữ liệu mới nhất từ máy chủ."
          )}
        </Alert>
      ) : null}

      <Card
        title={`Xin chào, ${user.full_name}`}
        description="Thông tin hồ sơ tài khoản hiện tại của bạn trên hệ thống Adaptive Edu."
        headerAction={
          <Button
            variant="outline"
            size="sm"
            isLoading={isFetching}
            loadingText="Đang làm mới..."
            onClick={() => void refetchUser()}
          >
            Làm mới
          </Button>
        }
      >
        <dl className="divide-y divide-slate-100">
          <div className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
            <dt className="text-sm font-medium text-slate-500">Họ và tên</dt>
            <dd className="text-sm font-medium text-slate-900 sm:col-span-2">
              {user.full_name}
            </dd>
          </div>
          <div className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
            <dt className="text-sm font-medium text-slate-500">Email</dt>
            <dd className="text-sm text-slate-900 sm:col-span-2">
              {user.email}
            </dd>
          </div>
          <div className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
            <dt className="text-sm font-medium text-slate-500">Vai trò</dt>
            <dd className="sm:col-span-2">
              <span className="inline-flex items-center rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-medium text-indigo-700">
                {ROLE_LABELS[user.role]}
              </span>
            </dd>
          </div>
          <div className="grid grid-cols-1 gap-1 py-3.5 sm:grid-cols-3 sm:gap-4">
            <dt className="text-sm font-medium text-slate-500">
              Ngày tạo tài khoản
            </dt>
            <dd className="text-sm text-slate-900 sm:col-span-2">
              {formatCreatedAt(user.created_at)}
            </dd>
          </div>
        </dl>
      </Card>
    </div>
  );
}
