import {
  BarChart3,
  BookOpen,
  BrainCircuit,
  Calendar,
  ChevronDown,
  GraduationCap,
  LayoutDashboard,
  LogOut,
  Mail,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  RefreshCw,
  ShieldCheck,
  Target,
  User as UserIcon,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import type { UserRole } from "../api/types";
import { useAuth } from "../auth/useAuth";
import { Button } from "../components/ui/Button";
import { SubjectProvider } from "../context/SubjectContext";
import { useSubject } from "../context/useSubject";
import { formatDateTimeHCM } from "../lib/format";

const ROLE_LABELS: Record<UserRole, string> = {
  learner: "Học viên",
  admin: "Quản trị viên",
};

interface NavMenuItem {
  to: string;
  label: string;
  subtitle: string;
  Icon: typeof LayoutDashboard;
  end?: boolean;
}

const NAV_MENU_ITEMS: ReadonlyArray<NavMenuItem> = [
  {
    to: "/",
    label: "Tổng quan",
    subtitle: "Dashboard & Gợi ý AI",
    Icon: LayoutDashboard,
    end: true,
  },
  {
    to: "/courses",
    label: "Khóa học",
    subtitle: "Lộ trình & Bài giảng",
    Icon: BookOpen,
  },
  {
    to: "/practice",
    label: "Luyện tập",
    subtitle: "Thích ứng & Kỹ năng",
    Icon: Target,
  },
  {
    to: "/mastery",
    label: "Năng lực BKT",
    subtitle: "Phân tích chuyên sâu",
    Icon: BarChart3,
  },
];

function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return "HV";
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

function GlobalSubjectSwitcher({ compact = false }: { compact?: boolean }) {
  const {
    subjects,
    selectedSubject,
    effectiveSubjectId,
    setSelectedSubjectId,
    isPending,
  } = useSubject();
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handleClickOutside = (event: MouseEvent) => {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  if (isPending) {
    return (
      <div className="flex h-10 w-44 animate-pulse items-center rounded-xl bg-slate-100 px-3" />
    );
  }

  if (subjects.length === 0 || !selectedSubject) {
    return null;
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-label="Chọn môn học hiện tại"
        className={`group flex items-center justify-between gap-2.5 rounded-xl border border-slate-200/90 bg-slate-50/80 px-3 py-2 text-left transition-all hover:border-indigo-300 hover:bg-indigo-50/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer ${
          compact ? "w-full" : "max-w-[260px] sm:max-w-xs"
        }`}
      >
        <div className="flex min-w-0 items-center gap-2.5">
          <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-indigo-600/10 text-indigo-600">
            <GraduationCap className="h-4 w-4" aria-hidden="true" />
          </div>
          <div className="min-w-0">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
              Môn học đang chọn
            </p>
            <p className="truncate text-xs font-bold text-slate-800 sm:text-sm">
              {selectedSubject.name}
            </p>
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-slate-400 transition-transform duration-150 group-hover:text-indigo-600 ${
            open ? "rotate-180 text-indigo-600" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label="Danh sách môn học"
          className="absolute left-0 z-50 mt-2 w-72 origin-top-left rounded-2xl border border-slate-200 bg-white p-2 shadow-xl shadow-slate-900/10 ring-1 ring-slate-900/5"
        >
          <div className="px-2.5 py-1.5">
            <p className="text-[11px] font-bold uppercase tracking-wider text-slate-400">
              Chuyển đổi môn học ({subjects.length})
            </p>
          </div>
          <div className="mt-1 space-y-1">
            {subjects.map((subject) => {
              const isSelected = subject.id === effectiveSubjectId;
              return (
                <button
                  key={subject.id}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    setSelectedSubjectId(subject.id);
                    setOpen(false);
                  }}
                  className={`flex w-full items-start justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors cursor-pointer ${
                    isSelected
                      ? "bg-indigo-50/90 text-indigo-950 ring-1 ring-inset ring-indigo-500/20"
                      : "text-slate-700 hover:bg-slate-50"
                  }`}
                >
                  <div className="min-w-0 flex-1">
                    <p
                      className={`truncate text-sm font-semibold ${
                        isSelected ? "text-indigo-700" : "text-slate-900"
                      }`}
                    >
                      {subject.name}
                    </p>
                    <p className="mt-0.5 text-xs text-slate-500 tabular-nums">
                      {`${subject.skill_count} kỹ năng · ${subject.question_count} câu hỏi`}
                    </p>
                  </div>
                  {isSelected ? (
                    <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-indigo-600" />
                  ) : null}
                </button>
              );
            })}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function UserProfileMenu() {
  const { user, isFetching, refetchUser, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) {
      return undefined;
    }
    const handleClickOutside = (event: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, [open]);

  if (!user) {
    return (
      <Button variant="outline" size="sm" onClick={logout}>
        <LogOut className="h-4 w-4" aria-hidden="true" />
        <span>Đăng xuất</span>
      </Button>
    );
  }

  const roleLabel = ROLE_LABELS[user.role];
  const initials = getInitials(user.full_name);

  return (
    <div ref={menuRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-label="Mở hồ sơ tài khoản"
        className="flex items-center gap-2.5 rounded-xl border border-slate-200/80 bg-white p-1.5 pr-3 text-left shadow-2xs transition-all hover:border-slate-300 hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 cursor-pointer"
      >
        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-indigo-600 to-violet-600 text-xs font-bold text-white shadow-xs">
          {initials}
        </div>
        <div className="hidden min-w-0 sm:block">
          <p className="max-w-[140px] truncate text-xs font-bold text-slate-900">
            {user.full_name}
          </p>
          <p className="text-[11px] font-medium text-slate-500">{roleLabel}</p>
        </div>
        <ChevronDown
          className={`h-3.5 w-3.5 text-slate-400 transition-transform ${
            open ? "rotate-180 text-indigo-600" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div className="absolute right-0 z-50 mt-2 w-80 origin-top-right rounded-2xl border border-slate-200 bg-white p-4 shadow-xl shadow-slate-900/10 ring-1 ring-slate-900/5">
          <div className="flex items-start justify-between gap-3 border-b border-slate-100 pb-3.5">
            <div className="flex min-w-0 items-center gap-3">
              <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 to-violet-600 text-sm font-bold text-white shadow-sm">
                {initials}
              </div>
              <div className="min-w-0">
                <p className="truncate text-sm font-bold text-slate-900">
                  {user.full_name}
                </p>
                <span className="mt-0.5 inline-flex items-center gap-1 rounded-full bg-indigo-50 px-2 py-0.5 text-[11px] font-semibold text-indigo-700">
                  <ShieldCheck className="h-3 w-3" aria-hidden="true" />
                  {roleLabel}
                </span>
              </div>
            </div>
            <button
              type="button"
              onClick={() => void refetchUser()}
              disabled={isFetching}
              title="Làm mới thông tin tài khoản"
              aria-label="Làm mới thông tin tài khoản"
              className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-100 hover:text-slate-700 disabled:opacity-50 cursor-pointer"
            >
              <RefreshCw
                className={`h-4 w-4 ${isFetching ? "animate-spin text-indigo-600" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>

          <dl className="space-y-2.5 py-3.5 text-xs">
            <div className="flex items-center gap-2.5 text-slate-600">
              <UserIcon className="h-4 w-4 shrink-0 text-slate-400" />
              <dt className="sr-only">Họ và tên</dt>
              <dd className="truncate font-medium text-slate-800">
                {user.full_name}
              </dd>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <Mail className="h-4 w-4 shrink-0 text-slate-400" />
              <dt className="sr-only">Email</dt>
              <dd className="truncate font-medium text-slate-800">
                {user.email}
              </dd>
            </div>
            <div className="flex items-center gap-2.5 text-slate-600">
              <Calendar className="h-4 w-4 shrink-0 text-slate-400" />
              <dt className="text-slate-500">Tham gia:</dt>
              <dd className="font-medium text-slate-800">
                {formatDateTimeHCM(user.created_at)}
              </dd>
            </div>
          </dl>

          <div className="border-t border-slate-100 pt-3">
            <Button
              variant="outline"
              size="sm"
              fullWidth
              onClick={() => {
                setOpen(false);
                logout();
              }}
              className="text-rose-600 hover:border-rose-200 hover:bg-rose-50 hover:text-rose-700"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Đăng xuất tài khoản</span>
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function SidebarNavContent({
  collapsed,
  onNavigate,
}: {
  collapsed: boolean;
  onNavigate?: () => void;
}) {
  return (
    <div className="flex flex-1 flex-col justify-between p-3">
      <nav aria-label="Điều hướng chính" className="space-y-1.5">
        {!collapsed ? (
          <p className="px-3 pb-1.5 pt-1 text-[11px] font-bold uppercase tracking-wider text-slate-400">
            Không gian học tập
          </p>
        ) : null}
        {NAV_MENU_ITEMS.map((item) => {
          const { Icon } = item;
          return (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={onNavigate}
              title={collapsed ? `${item.label} — ${item.subtitle}` : undefined}
              className={({ isActive }) =>
                `group flex items-center gap-3 rounded-xl px-3 py-2.5 transition-all ${
                  collapsed ? "justify-center" : ""
                } ${
                  isActive
                    ? "bg-gradient-to-r from-indigo-600 to-indigo-600/95 text-white shadow-sm shadow-indigo-600/20"
                    : "text-slate-600 hover:bg-slate-100/90 hover:text-slate-900"
                }`
              }
            >
              {({ isActive }) => (
                <>
                  <div
                    className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors ${
                      isActive
                        ? "bg-white/15 text-white"
                        : "bg-slate-100 text-slate-600 group-hover:bg-white group-hover:text-indigo-600"
                    }`}
                  >
                    <Icon className="h-5 w-5" aria-hidden="true" />
                  </div>
                  {!collapsed ? (
                    <div className="min-w-0 flex-1">
                      <p
                        className={`truncate text-sm font-bold ${
                          isActive ? "text-white" : "text-slate-800"
                        }`}
                      >
                        {item.label}
                      </p>
                      <p
                        className={`truncate text-[11px] ${
                          isActive ? "text-indigo-100" : "text-slate-400"
                        }`}
                      >
                        {item.subtitle}
                      </p>
                    </div>
                  ) : null}
                </>
              )}
            </NavLink>
          );
        })}
      </nav>

      {!collapsed ? (
        <div className="mt-6 rounded-2xl border border-indigo-100 bg-gradient-to-br from-indigo-50/90 via-violet-50/60 to-white p-4">
          <div className="flex items-center gap-2 text-indigo-700">
            <BrainCircuit className="h-4 w-4 shrink-0" aria-hidden="true" />
            <p className="text-xs font-bold">Adaptive BKT Engine</p>
          </div>
          <p className="mt-1.5 text-[11px] leading-relaxed text-slate-600">
            Hệ thống tự động ước lượng xác suất thành thạo kỹ năng sau mỗi câu
            trả lời để tối ưu lộ trình học.
          </p>
        </div>
      ) : null}
    </div>
  );
}

function AppLayoutShell() {
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(false);

  const isPracticeSessionRoute = /^\/practice\/sessions\/\d+/.test(
    location.pathname
  );
  const effectiveCollapsed = isPracticeSessionRoute || isSidebarCollapsed;

  return (
    <div className="min-h-screen bg-[#F8FAFC] text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200/80 bg-white/90 backdrop-blur-md">
        <div className="flex h-16 items-center justify-between gap-3 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-label={
                isMobileMenuOpen ? "Đóng menu điều hướng" : "Mở menu điều hướng"
              }
              aria-expanded={isMobileMenuOpen}
              className="inline-flex items-center justify-center rounded-xl border border-slate-200 p-2 text-slate-600 hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 lg:hidden cursor-pointer"
            >
              {isMobileMenuOpen ? (
                <X className="h-5 w-5" aria-hidden="true" />
              ) : (
                <Menu className="h-5 w-5" aria-hidden="true" />
              )}
            </button>

            <NavLink to="/" className="flex items-center gap-2.5 group">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-indigo-600 via-indigo-600 to-violet-600 text-white shadow-sm shadow-indigo-600/25 transition-transform group-hover:scale-[1.02]">
                <BrainCircuit className="h-5 w-5" aria-hidden="true" />
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-base font-extrabold tracking-tight text-slate-900">
                    Adaptive Edu
                  </span>
                  <span className="hidden rounded-md bg-indigo-50 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-indigo-700 ring-1 ring-inset ring-indigo-600/15 sm:inline-block">
                    BKT AI
                  </span>
                </div>
                <p className="hidden text-[11px] font-medium text-slate-500 sm:block">
                  Nền tảng học tập thích ứng thông minh
                </p>
              </div>
            </NavLink>

            <button
              type="button"
              onClick={() => setIsSidebarCollapsed((prev) => !prev)}
              aria-label={
                effectiveCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"
              }
              title={
                effectiveCollapsed ? "Mở rộng thanh bên" : "Thu gọn thanh bên"
              }
              className="ml-2 hidden rounded-xl border border-slate-200/80 p-2 text-slate-500 transition-colors hover:bg-slate-100 hover:text-slate-900 lg:inline-flex cursor-pointer"
            >
              {effectiveCollapsed ? (
                <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
              ) : (
                <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
              )}
            </button>
          </div>

          <div className="flex items-center gap-2.5 sm:gap-3.5">
            {!isPracticeSessionRoute ? (
              <div className="hidden md:block">
                <GlobalSubjectSwitcher />
              </div>
            ) : (
              <span className="hidden items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-semibold text-indigo-700 ring-1 ring-inset ring-indigo-500/20 sm:inline-flex">
                <Target className="h-3.5 w-3.5" aria-hidden="true" />
                Chế độ tập trung làm bài
              </span>
            )}
            <UserProfileMenu />
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-4rem)]">
        <aside
          className={`hidden shrink-0 border-r border-slate-200/80 bg-white transition-all duration-200 lg:flex lg:flex-col ${
            effectiveCollapsed ? "w-20" : "w-64"
          }`}
        >
          <SidebarNavContent collapsed={effectiveCollapsed} />
        </aside>

        {isMobileMenuOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/40 backdrop-blur-xs"
            />
            <aside className="relative z-50 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
              <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-600 text-white">
                    <BrainCircuit className="h-4 w-4" aria-hidden="true" />
                  </div>
                  <span className="text-base font-extrabold text-slate-900">
                    Adaptive Edu
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  aria-label="Đóng menu điều hướng"
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-5 w-5" aria-hidden="true" />
                </button>
              </div>
              <div className="border-b border-slate-100 p-3">
                <GlobalSubjectSwitcher compact />
              </div>
              <SidebarNavContent
                collapsed={false}
                onNavigate={() => setIsMobileMenuOpen(false)}
              />
            </aside>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-7xl">
            {!isPracticeSessionRoute ? (
              <div className="mb-4 md:hidden">
                <GlobalSubjectSwitcher compact />
              </div>
            ) : null}
            <Outlet />
          </div>
        </main>
      </div>
    </div>
  );
}

export function AppLayout() {
  return (
    <SubjectProvider>
      <AppLayoutShell />
    </SubjectProvider>
  );
}
