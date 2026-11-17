import {
  BarChart2,
  BookOpen,
  ChevronDown,
  LayoutGrid,
  LogOut,
  Menu,
  Target,
  X,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useAuth } from "../auth/useAuth";
import { SubjectProvider } from "../context/SubjectContext";
import { useSubject } from "../context/useSubject";

interface NavMenuItem {
  to: string;
  label: string;
  Icon: typeof LayoutGrid;
  end?: boolean;
}

const NAV_MENU_ITEMS: ReadonlyArray<NavMenuItem> = [
  { to: "/", label: "Tổng quan", Icon: LayoutGrid, end: true },
  { to: "/courses", label: "Khóa học", Icon: BookOpen },
  { to: "/practice", label: "Luyện tập", Icon: Target },
  { to: "/mastery", label: "Tiến độ", Icon: BarChart2 },
];

function SubjectSelector() {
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
    return <div className="h-8 w-36 animate-pulse rounded-lg bg-slate-100" />;
  }

  if (subjects.length === 0 || !selectedSubject) {
    return null;
  }

  if (subjects.length === 1) {
    return (
      <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-1.5 text-xs font-medium text-slate-700">
        <BookOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        <span className="truncate max-w-[200px]">{selectedSubject.name}</span>
      </div>
    );
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        aria-haspopup="listbox"
        className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
      >
        <BookOpen className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
        <span className="max-w-[180px] truncate">{selectedSubject.name}</span>
        <ChevronDown className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
      </button>

      {open ? (
        <div
          role="listbox"
          className="absolute right-0 z-50 mt-1.5 w-60 rounded-xl border border-slate-200 bg-white p-1 shadow-lg"
        >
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
                className={`flex w-full items-center justify-between rounded-lg px-3 py-2 text-left text-xs font-medium cursor-pointer ${
                  isSelected
                    ? "bg-indigo-50 text-indigo-700"
                    : "text-slate-700 hover:bg-slate-50"
                }`}
              >
                <span className="truncate">{subject.name}</span>
                <span className="ml-2 shrink-0 text-[11px] text-slate-400 tabular-nums">
                  {`${subject.skill_count} chuyên đề`}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}

function SidebarNav({ onNavigate }: { onNavigate?: () => void }) {
  return (
    <nav aria-label="Điều hướng chính" className="space-y-1 p-3">
      {NAV_MENU_ITEMS.map(({ to, label, Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            `flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
              isActive
                ? "bg-indigo-50 text-indigo-700"
                : "text-slate-600 hover:bg-slate-100 hover:text-slate-900"
            }`
          }
        >
          <Icon className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{label}</span>
        </NavLink>
      ))}
    </nav>
  );
}

function AppLayoutShell() {
  const { user, logout } = useAuth();
  const location = useLocation();
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);

  const isFocusRoute = /^\/practice\/sessions\/\d+/.test(location.pathname);

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white">
        <div className="flex h-14 items-center justify-between gap-4 px-4 sm:px-6">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen((prev) => !prev)}
              aria-label={isMobileMenuOpen ? "Đóng menu" : "Mở menu"}
              aria-expanded={isMobileMenuOpen}
              className="inline-flex items-center justify-center rounded-lg border border-slate-200 p-1.5 text-slate-600 hover:bg-slate-100 lg:hidden cursor-pointer"
            >
              {isMobileMenuOpen ? (
                <X className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Menu className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <NavLink to="/" className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-indigo-600 text-white">
                <BookOpen className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-bold tracking-tight text-slate-900">
                Adaptive Edu
              </span>
            </NavLink>
          </div>

          <div className="flex items-center gap-3">
            {!isFocusRoute ? <SubjectSelector /> : null}
            {user ? (
              <span className="hidden text-xs font-medium text-slate-600 sm:inline">
                {user.full_name}
              </span>
            ) : null}
            <button
              type="button"
              onClick={logout}
              title="Đăng xuất"
              className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-600 hover:bg-slate-50 hover:text-slate-900 cursor-pointer"
            >
              <LogOut className="h-3.5 w-3.5" aria-hidden="true" />
              <span className="hidden sm:inline">Thoát</span>
            </button>
          </div>
        </div>
      </header>

      <div className="flex min-h-[calc(100vh-3.5rem)]">
        {!isFocusRoute ? (
          <aside className="hidden w-52 shrink-0 border-r border-slate-200 bg-white lg:block">
            <SidebarNav />
          </aside>
        ) : null}

        {isMobileMenuOpen ? (
          <div className="fixed inset-0 z-40 flex lg:hidden">
            <button
              type="button"
              aria-label="Đóng menu"
              onClick={() => setIsMobileMenuOpen(false)}
              className="fixed inset-0 bg-slate-900/30"
            />
            <aside className="relative z-50 flex w-60 max-w-[80vw] flex-col bg-white shadow-xl">
              <div className="flex h-14 items-center justify-between border-b border-slate-100 px-4">
                <span className="text-sm font-bold text-slate-900">
                  Adaptive Edu
                </span>
                <button
                  type="button"
                  onClick={() => setIsMobileMenuOpen(false)}
                  className="rounded-lg p-1 text-slate-500 hover:bg-slate-100 cursor-pointer"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
              <SidebarNav onNavigate={() => setIsMobileMenuOpen(false)} />
            </aside>
          </div>
        ) : null}

        <main className="min-w-0 flex-1 px-4 py-6 sm:px-6 lg:px-8">
          <div className="mx-auto max-w-6xl">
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
