import { useEffect, useRef, useState, type ReactNode } from "react";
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
  { to: "/courses", label: "Khóa học", also: ["/learn/", "/lessons/"] },
  { to: "/practice", label: "Luyện tập", also: ["/practice/"] },
  { to: "/bat-dau", label: "Mục tiêu" },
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

function AccountMenu({ up = false }: { up?: boolean }) {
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
        className="relative grid h-[34px] w-[34px] cursor-pointer place-items-center rounded-full border-[1.5px] border-accent/30 bg-accent-soft text-[13px] font-semibold text-accent"
      >
        {initialsOf(user.full_name)}
        <span className="absolute -right-px -bottom-px h-2 w-2 rounded-full border-2 border-paper-2 bg-sage" />
      </button>
      {open ? (
        <div
          role="menu"
          className={`panel absolute z-50 w-60 p-2 shadow-lg ${
            up ? "bottom-0 left-[calc(100%+10px)]" : "right-0 mt-2"
          }`}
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

const RAIL_ICONS: Record<string, ReactNode> = {
  "/": (
    <>
      <path d="M3 10.5 12 3l9 7.5" />
      <path d="M5 9.5V20h14V9.5" />
      <path d="M10 20v-6h4v6" />
    </>
  ),
  "/courses": (
    <>
      <path d="M4 5.5A1.5 1.5 0 0 1 5.5 4H11v16H5.5A1.5 1.5 0 0 1 4 18.5z" />
      <path d="M20 5.5A1.5 1.5 0 0 0 18.5 4H13v16h5.5a1.5 1.5 0 0 0 1.5-1.5z" />
    </>
  ),
  "/practice": (
    <>
      <path d="M12 3v3M12 18v3M3 12h3M18 12h3M6 6l2 2M16 16l2 2M6 18l2-2M16 8l2-2" />
      <circle cx="12" cy="12" r="3" />
    </>
  ),
  "/tests": (
    <>
      <circle cx="12" cy="13" r="7" />
      <path d="M12 10v3.5l2.5 1.5M9.5 3h5" />
    </>
  ),
  "/mastery": (
    <>
      <path d="M4 19V11M9.5 19V7M15 19v-5M20 19V4" />
    </>
  ),
  "/bat-dau": (
    <>
      <circle cx="12" cy="12" r="8" />
      <circle cx="12" cy="12" r="4" />
      <circle cx="12" cy="12" r="0.8" fill="currentColor" />
    </>
  ),
};

const RAIL_ITEMS: ReadonlyArray<NavMenuItem> = [
  { to: "/", label: "Trang chủ", end: true },
  { to: "/courses", label: "Khóa học", also: ["/learn/", "/lessons/", "/courses/"] },
  { to: "/practice", label: "Luyện tập", also: ["/practice/"] },
  { to: "/tests", label: "Kiểm tra" },
  { to: "/mastery", label: "Năng lực" },
  { to: "/bat-dau", label: "Mục tiêu & Đầu vào" },
];

function railClass(item: NavMenuItem, pathname: string) {
  return ({ isActive }: { isActive: boolean }) => {
    const on = isActive || (item.also?.some((p) => pathname.startsWith(p)) ?? false);
    return `group relative grid h-[42px] w-[42px] place-items-center rounded-[10px] transition-colors ${
      on
        ? "bg-accent-soft text-accent before:absolute before:-left-2.5 before:h-5 before:w-[3px] before:rounded-r before:bg-accent"
        : "text-ink-3 hover:bg-paper-3 hover:text-ink"
    }`;
  };
}

export function AppLayout() {
  const { pathname } = useLocation();
  const isWide =
    ["/", "/courses", "/mastery", "/practice", "/tests"].includes(pathname) ||
    pathname.startsWith("/learn/") ||
    pathname.startsWith("/courses/");
  return (
    <div className="min-h-screen text-ink">
      {/* Thanh dọc bên trái (màn rộng) */}
      <nav
        aria-label="Điều hướng chính"
        className="fixed inset-y-0 left-0 z-40 hidden w-[62px] flex-col items-center border-r border-line bg-paper-2 py-4 md:flex"
      >
        <NavLink to="/" className="pb-5 font-serif text-[17px] font-bold text-ink">
          a<span className="text-accent">.</span>
        </NavLink>
        <div className="flex flex-col gap-1.5">
          {RAIL_ITEMS.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              aria-label={item.label}
              className={railClass(item, pathname)}
            >
              <svg
                viewBox="0 0 24 24"
                width={18}
                height={18}
                fill="none"
                stroke="currentColor"
                strokeWidth={1.7}
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                {RAIL_ICONS[item.to]}
              </svg>
              <span className="pointer-events-none absolute top-1/2 left-[calc(100%+12px)] z-10 -translate-y-1/2 rounded-md bg-ink px-2.5 py-1 font-mono text-[10.5px] whitespace-nowrap text-white opacity-0 shadow-lg transition-opacity group-hover:opacity-100">
                {item.label}
              </span>
            </NavLink>
          ))}
        </div>
        <div className="flex-1" />
        <AccountMenu up />
      </nav>
      {/* Thanh trên (điện thoại) */}
      <nav
        aria-label="Điều hướng"
        className="sticky top-0 z-40 flex h-[54px] items-center gap-5 border-b border-line bg-paper/90 px-4 backdrop-blur md:hidden"
      >
        <NavLink to="/" className="font-serif text-lg font-bold text-ink">
          adaptive<span className="text-accent">.</span>
        </NavLink>
        {NAV_MENU_ITEMS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={navClass(item, pathname)}>
            {item.label}
          </NavLink>
        ))}
        <div className="ml-auto">
          <AccountMenu />
        </div>
      </nav>
      <main className="md:ml-[62px]">
        <div
          className={
            isWide
              ? "mx-auto max-w-[1180px] px-5 pb-16 sm:px-8"
              : "mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:py-10"
          }
        >
          <Outlet />
        </div>
      </main>
    </div>
  );
}
