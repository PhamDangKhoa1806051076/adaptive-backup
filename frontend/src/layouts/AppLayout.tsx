import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { flattenLessons, useCourseDetails } from "../api/content";
import { useAuth } from "../auth/useAuth";
import { Avatar } from "../components/Avatar";
import {
  IconBell,
  IconBook,
  IconChevronRight,
  IconClock,
  IconClose,
  IconCompass,
  IconGrid,
  IconLogout,
  IconMail,
  IconMessage,
  IconMenu,
  IconPanelToggle,
  IconPractice,
  IconRoute,
  IconSearch,
  IconSettings,
  IconTrend,
  IconUsers,
} from "../components/Icons";
import { Logo } from "../components/Logo";
import { usePanelCollapsed } from "../hooks/usePanelCollapsed";

const NAV = [
  { to: "/", label: "Dashboard", icon: IconGrid, end: true },
  { to: "/dinh-huong", label: "Định hướng", icon: IconCompass },
  { to: "/lo-trinh", label: "Lộ trình học", icon: IconRoute },
  { to: "/nang-luc", label: "Năng lực", icon: IconTrend },
  { to: "/hanh-vi", label: "Hành vi học tập", icon: IconClock },
  { to: "/luyen-tap", label: "Luyện tập", icon: IconPractice },
  { to: "/thu-vien", label: "Thư viện học liệu", icon: IconBook },
  { to: "/tu-van", label: "Tư vấn học vụ", icon: IconMessage },
  { to: "/nhom", label: "Nhóm học tập", icon: IconUsers },
];

// Chỉ giảng viên / quản trị thấy
const STAFF_NAV = [{ to: "/ho-tro", label: "Yêu cầu hỗ trợ", icon: IconBell, end: false }];

const SIDEBAR_STORAGE_KEY = "luma_sidebar_collapsed";

function getNavClass(collapsed: boolean) {
  return ({ isActive }: { isActive: boolean }) =>
    `flex h-11 items-center rounded-[14px] text-[14.5px] transition ${
      collapsed ? "mx-auto w-11 justify-center px-0" : "gap-3.5 px-4"
    } ${
      isActive
        ? "border border-brand/20 bg-brand-soft/90 font-semibold text-brand-ink shadow-[0_4px_12px_-6px_rgb(117_97_231/0.35)]"
        : "text-ink hover:bg-white/70"
    }`;
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="eyebrow px-4 text-[11px] text-muted">{children}</p>;
}

function Sidebar({
  collapsed = false,
  onToggleCollapse,
  onNavigate,
}: {
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onNavigate?: () => void;
}) {
  const { logout, user } = useAuth();
  const navClass = getNavClass(collapsed);
  const nav = user?.role === "teacher" || user?.role === "admin" ? [...NAV, ...STAFF_NAV] : NAV;

  return (
    <div className={`flex h-full flex-col pb-6 pt-7 ${collapsed ? "px-3" : "px-4"}`}>
      <div
        className={
          collapsed
            ? "flex flex-col items-center gap-3"
            : "flex items-center justify-between gap-2 px-3"
        }
      >
        <Link to="/" onClick={onNavigate} aria-label="luma, về Dashboard">
          <Logo compact={collapsed} />
        </Link>
        {onToggleCollapse && (
          <button
            type="button"
            onClick={onToggleCollapse}
            aria-expanded={!collapsed}
            aria-label={collapsed ? "Mở rộng thanh chức năng" : "Thu gọn thanh chức năng"}
            title={collapsed ? "Mở rộng thanh chức năng" : "Thu gọn thanh chức năng"}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-page hover:text-ink"
          >
            <IconPanelToggle size={18} />
          </button>
        )}
      </div>

      <nav aria-label="Tổng quan" className={collapsed ? "mt-8 space-y-1.5" : "mt-10 space-y-1.5"}>
        {!collapsed && <SectionLabel>Tổng quan</SectionLabel>}
        <div className={collapsed ? "space-y-1.5" : "space-y-1.5 pt-3"}>
          {nav.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              onClick={onNavigate}
              title={collapsed ? label : undefined}
              aria-label={collapsed ? label : undefined}
              className={navClass}
            >
              <Icon size={20} className="shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
          ))}
        </div>
      </nav>

      {!collapsed && (
        <div className="mt-12">
          <SectionLabel>Vòng học tập của bạn</SectionLabel>
          <p className="mt-3 px-4 text-[13px] leading-relaxed text-muted">
            Chưa có người học cùng hay người hướng dẫn.
          </p>
        </div>
      )}

      <div className="mt-auto space-y-1.5 pt-8">
        {collapsed ? (
          <div className="mx-2 mb-3 h-px bg-line" />
        ) : (
          <SectionLabel>Cài đặt</SectionLabel>
        )}
        <div className={collapsed ? "space-y-1.5" : "space-y-1.5 pt-3"}>
          <NavLink
            to="/cai-dat"
            onClick={onNavigate}
            title={collapsed ? "Cài đặt" : undefined}
            aria-label={collapsed ? "Cài đặt" : undefined}
            className={navClass}
          >
            <IconSettings size={20} className="shrink-0" />
            {!collapsed && <span>Cài đặt</span>}
          </NavLink>
          <button
            type="button"
            onClick={logout}
            title={collapsed ? "Đăng xuất" : undefined}
            aria-label={collapsed ? "Đăng xuất" : undefined}
            className={`flex h-11 items-center rounded-[12px] text-[15px] text-warn transition hover:bg-[#FCF1EB] ${
              collapsed ? "mx-auto w-11 justify-center px-0" : "w-full gap-3.5 px-4"
            }`}
          >
            <IconLogout size={20} className="shrink-0" />
            {!collapsed && <span>Đăng xuất</span>}
          </button>
        </div>
      </div>
    </div>
  );
}

/** Ô tìm kiếm: lọc tên bài và chương trong các khóa đang có. */
function SearchBox() {
  const navigate = useNavigate();
  const { data } = useCourseDetails();
  const lessons = useMemo(() => flattenLessons(data), [data]);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState(false);
  const boxRef = useRef<HTMLDivElement>(null);

  const q = query.trim().toLocaleLowerCase("vi");
  const results = q
    ? lessons
        .filter((l) =>
          `${l.title} ${l.unitTitle} ${l.courseTitle}`.toLocaleLowerCase("vi").includes(q)
        )
        .slice(0, 6)
    : [];

  useEffect(() => {
    const close = (e: MouseEvent) => {
      if (!boxRef.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, []);

  const go = (id: number) => {
    setQuery("");
    setOpen(false);
    navigate(`/bai-hoc/${id}`);
  };

  return (
    <div ref={boxRef} className="relative min-w-0 flex-1">
      <IconSearch
        size={20}
        className="pointer-events-none absolute left-5 top-1/2 -translate-y-1/2 text-ink-2"
      />
      <input
        type="search"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) go(results[0].lessonId);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Tìm bài học, chương hoặc khóa học"
        aria-label="Tìm kiếm"
        className="liquid-glass-input h-[48px] w-full rounded-full pl-[50px] pr-5 text-[14.5px] text-ink placeholder:text-muted"
      />
      {open && q && (
        <div className="liquid-glass-modal absolute left-0 right-0 top-[56px] z-30 overflow-hidden rounded-[20px] py-2">
          {results.length === 0 ? (
            <p className="px-5 py-3 text-[14px] text-muted">Không tìm thấy bài nào.</p>
          ) : (
            results.map((l) => (
              <button
                key={l.lessonId}
                type="button"
                onClick={() => go(l.lessonId)}
                className="block w-full px-5 py-2.5 text-left hover:bg-page"
              >
                <span className="block text-[14px] font-medium text-ink">{l.title}</span>
                <span className="block text-[12px] text-muted">
                  {l.courseTitle} · {l.unitTitle}
                </span>
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}

function RoundIconButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled
      title={`${label}: chưa có`}
      aria-label={label}
      className="liquid-glass-pill hidden h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full text-ink sm:flex"
    >
      {children}
    </button>
  );
}

export function AppLayout() {
  const { user } = useAuth();
  const [drawer, setDrawer] = useState(false);
  const [collapsed, toggleSidebar] = usePanelCollapsed(SIDEBAR_STORAGE_KEY);
  const location = useLocation();

  useEffect(() => {
    document.body.style.overflow = drawer ? "hidden" : "";
  }, [drawer]);

  const name = user?.full_name ?? "";

  return (
    <div className="liquid-glass-canvas flex min-h-screen">
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 overflow-y-auto overflow-x-hidden border-r border-white/80 bg-white/75 backdrop-blur-xl transition-[width] duration-200 lg:block ${
          collapsed ? "w-[78px]" : "w-[224px]"
        }`}
      >
        <Sidebar collapsed={collapsed} onToggleCollapse={toggleSidebar} />
      </aside>

      {drawer && (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true">
          <button
            type="button"
            aria-label="Đóng menu"
            onClick={() => setDrawer(false)}
            className="absolute inset-0 bg-ink/25 backdrop-blur-sm"
          />
          <div className="relative h-full w-[260px] overflow-y-auto border-r border-white/80 bg-white/88 backdrop-blur-xl">
            <button
              type="button"
              onClick={() => setDrawer(false)}
              aria-label="Đóng menu"
              className="absolute right-3 top-6 flex h-9 w-9 items-center justify-center rounded-full text-ink"
            >
              <IconClose size={20} />
            </button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <div className="min-w-0 flex-1 px-4 pb-8 pt-4 sm:px-7 sm:pt-8">
        <header className="flex items-center gap-3 sm:gap-5">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Mở menu"
            className="liquid-glass-pill flex h-[48px] w-[48px] shrink-0 items-center justify-center rounded-full lg:hidden"
          >
            <IconMenu size={20} />
          </button>
          <div className="max-w-[754px] min-w-0 flex-1">
            <SearchBox key={location.pathname} />
          </div>
          <div className="ml-auto flex items-center gap-4">
            <RoundIconButton label="Tin nhắn">
              <IconMail size={20} />
            </RoundIconButton>
            <RoundIconButton label="Thông báo">
              <IconBell size={20} />
            </RoundIconButton>
            <span className="hidden h-10 w-px bg-line sm:block" />
            <Link to="/cai-dat" className="flex items-center gap-3 rounded-full pr-1">
              <Avatar name={name} size={42} />
              <span className="hidden max-w-[160px] truncate text-[17px] font-medium text-ink md:block">
                {name}
              </span>
              <IconChevronRight size={18} className="hidden text-muted md:block" />
            </Link>
          </div>
        </header>
        <main className="mt-7">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
