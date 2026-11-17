import { useEffect, useRef, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import type { UserRole } from "../api/types";
import { useAuth } from "../auth/useAuth";

const ROLE_LABELS: Record<UserRole, string> = {
  learner: "Học viên",
  admin: "Quản trị viên",
};

interface NavMenuItem {
  to: string;
  label: string;
  end?: boolean;
  /** Các đường dẫn khác cũng tính là đang ở mục này. */
  also?: ReadonlyArray<string>;
}

const NAV_MENU_ITEMS: ReadonlyArray<NavMenuItem> = [
  { to: "/", label: "Trang chủ", end: true },
  { to: "/courses", label: "Khóa học", also: ["/learn/", "/lessons/", "/practice/"] },
];

function navClass(item: NavMenuItem, pathname: string) {
  const extra = item.also?.some((p) => pathname.startsWith(p)) ?? false;
  return ({ isActive }: { isActive: boolean }) => navLinkClassName({ isActive: isActive || extra });
}

function navLinkClassName({ isActive }: { isActive: boolean }): string {
  return `relative whitespace-nowrap py-1.5 font-mono text-[11px] font-medium uppercase tracking-[0.12em] transition-colors after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:bg-accent after:transition-transform after:origin-left ${
    isActive
      ? "text-ink after:scale-x-100"
      : "text-ink-2 hover:text-ink after:scale-x-0"
  }`;
}

function initialsOf(fullName: string): string {
  const parts = fullName.trim().split(/\s+/);
  const last = parts[parts.length - 1] ?? "";
  return (last[0] ?? "?").toUpperCase();
}

function AccountMenu() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  if (!user) return null;

  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label="Tài khoản"
        className="relative grid h-8 w-8 cursor-pointer place-items-center rounded-full bg-accent text-[13px] font-semibold text-white"
      >
        {initialsOf(user.full_name)}
        <span className="absolute -right-px -bottom-px h-2 w-2 rounded-full border-2 border-paper bg-emerald-600" />
      </button>
      {open ? (
        <div
          role="menu"
          className="panel absolute right-0 z-50 mt-2 w-60 p-2 shadow-lg"
        >
          <div className="border-b border-line-soft px-3 pt-2 pb-3">
            <p className="text-sm font-semibold text-ink">{user.full_name}</p>
            <p className="truncate text-xs text-ink-3">{user.email}</p>
            <p className="mono-label mt-2 !text-[10px]">
              {ROLE_LABELS[user.role]}
            </p>
          </div>
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              logout();
            }}
            className="mt-1 w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm text-ink-2 hover:bg-paper-3 hover:text-ink"
          >
            Đăng xuất
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function AppLayout() {
  const { pathname } = useLocation();
  const isWide =
    ["/", "/courses", "/mastery", "/practice", "/tests"].includes(pathname) ||
    pathname.startsWith("/learn/") ||
    pathname.startsWith("/courses/");
  return (
    <div className="min-h-screen bg-paper text-ink">
      <nav
        aria-label="Điều hướng chính"
        className="sticky top-0 z-40 border-b border-line bg-paper/90 backdrop-blur"
      >
        <div className="mx-auto flex h-[60px] max-w-[1180px] items-center gap-8 px-5 sm:px-8">
          <NavLink
            to="/"
            className="font-serif text-2xl leading-none font-semibold tracking-tight text-ink"
          >
            adaptive<span className="text-accent">.</span>
          </NavLink>
          <div className="hidden gap-6 md:flex">
            {NAV_MENU_ITEMS.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={navClass(item, pathname)}
              >
                {item.label}
              </NavLink>
            ))}
          </div>
          <div className="ml-auto flex items-center gap-4">
            <AccountMenu />
          </div>
        </div>
        <div className="flex gap-5 overflow-x-auto border-t border-line-soft px-5 py-2.5 md:hidden">
          {NAV_MENU_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={navClass(item, pathname)}
            >
              {item.label}
            </NavLink>
          ))}
        </div>
      </nav>
      <main
        className={
          isWide
            ? "mx-auto max-w-[1180px] px-5 pb-16 sm:px-8"
            : "mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:py-10"
        }
      >
        <Outlet />
      </main>
    </div>
  );
}
