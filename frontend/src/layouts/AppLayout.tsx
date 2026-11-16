import { useState } from "react";
import { NavLink, Outlet } from "react-router-dom";
import type { UserRole } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Button } from "../components/ui/Button";

const ROLE_LABELS: Record<UserRole, string> = {
  learner: "Học viên",
  admin: "Quản trị viên",
};

interface NavMenuItem {
  to: string;
  label: string;
  end?: boolean;
}

const NAV_MENU_ITEMS: ReadonlyArray<NavMenuItem> = [
  { to: "/", label: "Trang chủ", end: true },
  { to: "/courses", label: "Khóa học" },
  { to: "/practice", label: "Luyện tập" },
  { to: "/mastery", label: "Năng lực" },
];

interface UpcomingMenuItem {
  label: string;
}

const UPCOMING_MENU_ITEMS: ReadonlyArray<UpcomingMenuItem> = [
  { label: "Lộ trình học" },
];

function getNavLinkClassName({ isActive }: { isActive: boolean }): string {
  return `flex items-center justify-between rounded-xl px-3 py-2.5 text-sm font-medium transition-colors ${
    isActive
      ? "bg-indigo-50 text-indigo-700"
      : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
  }`;
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng chính" className="flex flex-1 flex-col gap-1 p-4">
      <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
        Danh mục
      </p>
      {NAV_MENU_ITEMS.map((item) => (
        <NavLink
          key={item.to}
          to={item.to}
          end={item.end}
          onClick={onNavigate}
          className={getNavLinkClassName}
        >
          <span>{item.label}</span>
        </NavLink>
      ))}

      <div className="mt-4 space-y-1">
        <p className="px-3 pb-1 text-xs font-semibold uppercase tracking-wider text-slate-400">
          Tính năng sắp có
        </p>
        {UPCOMING_MENU_ITEMS.map((item) => (
          <button
            key={item.label}
            type="button"
            disabled
            aria-disabled="true"
            className="flex w-full cursor-not-allowed items-center justify-between rounded-xl px-3 py-2.5 text-left text-sm font-medium text-slate-400 opacity-75"
          >
            <span>{item.label}</span>
            <span className="rounded-full bg-slate-100 px-2 py-0.5 text-xs font-medium text-slate-500">
              Sắp ra mắt
            </span>
          </button>
        ))}
      </div>
    </nav>
  );
}

export function AppLayout() {
  const { user, logout } = useAuth();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const roleLabel = user ? ROLE_LABELS[user.role] : "";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="flex h-16 items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-label={
                isMobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"
              }
              aria-expanded={isMobileMenuOpen}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 lg:hidden cursor-pointer"
            >
              <svg
                className="h-5 w-5"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden="true"
              >
                {isMobileMenuOpen ? (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M6 18L18 6M6 6l12 12"
                  />
                ) : (
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M3.75 6.75h16.5M3.75 12h16.5m-16.5 5.25h16.5"
                  />
                )}
              </svg>
            </button>

            <div className="flex items-center gap-2.5">
              <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-indigo-600 text-white shadow-xs">
                <svg
                  className="h-5 w-5"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2"
                  aria-hidden="true"
                >
                  <path
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    d="M12 6.042A8.967 8.967 0 006 3.75c-1.052 0-2.062.18-3 .512v14.25A8.987 8.987 0 016 18c2.305 0 4.408.867 6 2.292m0-14.25a8.966 8.966 0 016-2.292c1.052 0 2.062.18 3 .512v14.25A8.987 8.987 0 0018 18a8.967 8.967 0 00-6 2.292m0-14.25v14.25"
                  />
                </svg>
              </div>
              <div>
                <span className="text-base font-bold tracking-tight text-slate-900">
                  Adaptive Edu
                </span>
                <p className="hidden text-xs text-slate-500 sm:block">
                  Nền tảng học tập thích ứng
                </p>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {user ? (
              <div className="hidden items-center gap-2.5 sm:flex">
                <div className="text-right">
                  <p className="text-sm font-medium text-slate-900">
                    {user.full_name}
                  </p>
                  <p className="text-xs text-slate-500">{roleLabel}</p>
                </div>
              </div>
            ) : null}
            <Button variant="outline" size="sm" onClick={logout}>
              Đăng xuất
            </Button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-4rem)]">
        <aside className="hidden w-64 shrink-0 border-r border-slate-200 bg-white lg:flex lg:flex-col">
          <SidebarContent />
        </aside>

        {isMobileMenuOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/40"
            />
            <aside className="relative z-50 flex w-64 max-w-full flex-col bg-white shadow-xl">
              <div className="flex h-16 items-center justify-between border-b border-slate-200 px-4">
                <span className="text-base font-bold text-slate-900">
                  Adaptive Edu
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  aria-label="Đóng menu điều hướng"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <svg
                    className="h-5 w-5"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="2"
                    aria-hidden="true"
                  >
                    <path
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      d="M6 18L18 6M6 6l12 12"
                    />
                  </svg>
                </button>
              </div>
              {user ? (
                <div className="border-b border-slate-100 px-4 py-3 sm:hidden">
                  <p className="text-sm font-medium text-slate-900">
                    {user.full_name}
                  </p>
                  <p className="text-xs text-slate-500">{roleLabel}</p>
                </div>
              ) : null}
              <SidebarContent onNavigate={() => setIsMobileMenuOpen(false)} />
            </aside>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 p-4 sm:p-6 lg:p-8">
          <div className="mx-auto max-w-4xl">
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}
