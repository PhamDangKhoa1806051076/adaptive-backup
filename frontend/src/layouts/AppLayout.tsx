import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link, NavLink, Outlet, useLocation, useNavigate } from "react-router-dom";
import { flattenLessons, useCourseDetails } from "../api/content";
import { useAuth } from "../auth/useAuth";
import { Avatar } from "../components/Avatar";
import {
  IconBell,
  IconBook,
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
    `flex h-11 items-center rounded-[12px] text-[15px] transition ${
      collapsed ? "mx-auto w-11 justify-center px-0" : "gap-3 px-3"
    } ${
      isActive
        ? "bg-[#e6dffc] font-semibold text-brand-ink"
        : "text-ink hover:bg-white"
    }`;
}

function SectionLabel({ children }: { children: ReactNode }) {
  return <p className="px-3 text-[14px] leading-[22px] text-muted">{children}</p>;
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
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] text-muted transition hover:bg-white hover:text-ink"
          >
            <IconPanelToggle size={18} />
          </button>
        )}
      </div>

      <nav aria-label="Tổng quan" className="mt-8">
        {!collapsed && <SectionLabel>Tổng quan</SectionLabel>}
        <div className={collapsed ? "space-y-1" : "space-y-1 pt-2"}>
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
        <div className="mt-8">
          <SectionLabel>Vòng học tập của bạn</SectionLabel>
          <p className="mt-1 px-3 text-[14px] leading-[22px] text-ink-2">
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
        <div className={collapsed ? "space-y-1" : "space-y-1 pt-2"}>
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
            className={`flex h-11 items-center rounded-[12px] text-[15px] text-[#b4561f] transition hover:bg-white ${
              collapsed ? "mx-auto w-11 justify-center px-0" : "w-full gap-3 px-3"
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
        className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-muted"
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
        className="h-11 w-full text-ellipsis rounded-full border border-field bg-white pl-11 pr-4 text-[15px] text-ink placeholder:text-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/25"
      />
      {open && q && (
        <div className="absolute left-0 right-0 top-[50px] z-30 overflow-hidden rounded-[16px] border border-line bg-white py-2 shadow-[0_12px_32px_-12px_rgb(24_23_31/0.25)]">
          {results.length === 0 ? (
            <p className="px-4 py-3 text-[15px] text-muted">Không tìm thấy bài nào.</p>
          ) : (
            results.map((l) => (
              <button
                key={l.lessonId}
                type="button"
                onClick={() => go(l.lessonId)}
                className="block w-full px-4 py-2.5 text-left hover:bg-page"
              >
                <span className="block text-[15px] font-medium leading-[24px] text-ink">{l.title}</span>
                <span className="block text-[14px] leading-[22px] text-muted">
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

function HeaderIconButton({ label, children }: { label: string; children: ReactNode }) {
  return (
    <button
      type="button"
      disabled
      title={`${label}: chưa có`}
      aria-label={label}
      className="hidden h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-muted sm:flex"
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
  // Trang chủ đã theo kiểu phẳng, nền trắng, chữ Be Vietnam Pro. Nội dung các trang còn lại vẫn là
  // thẻ kính (cần nền màu để tách thẻ) và chữ Inter (phông mới rộng hơn, làm rớt dòng thanh tab)
  const flat = location.pathname === "/";

  return (
    <div className={`flex min-h-screen font-viet ${flat ? "bg-white" : "liquid-glass-canvas"}`}>
      <aside
        className={`sticky top-0 hidden h-screen shrink-0 overflow-y-auto overflow-x-hidden border-r border-line bg-page transition-[width] duration-200 lg:block ${
          collapsed ? "w-[78px]" : "w-[240px]"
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
            className="absolute inset-0 bg-ink/40"
          />
          <div className="relative h-full w-[260px] overflow-y-auto bg-page">
            <button
              type="button"
              onClick={() => setDrawer(false)}
              aria-label="Đóng menu"
              className="absolute right-3 top-6 flex h-9 w-9 items-center justify-center rounded-[12px] text-ink"
            >
              <IconClose size={20} />
            </button>
            <Sidebar onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}

      <div className={`min-w-0 flex-1 px-4 pb-12 pt-4 sm:px-7 sm:pt-6 ${flat ? "xl:px-10" : ""}`}>
        <header className="flex items-center gap-3 sm:gap-5">
          <button
            type="button"
            onClick={() => setDrawer(true)}
            aria-label="Mở menu"
            className="-ml-2.5 flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] text-ink lg:hidden"
          >
            <IconMenu size={20} />
          </button>
          <div className="max-w-[560px] min-w-0 flex-1">
            <SearchBox key={location.pathname} />
          </div>
          <div className="ml-auto flex items-center gap-1">
            <HeaderIconButton label="Tin nhắn">
              <IconMail size={20} />
            </HeaderIconButton>
            <HeaderIconButton label="Thông báo">
              <IconBell size={20} />
            </HeaderIconButton>
            <Link to="/cai-dat" className="flex items-center gap-2.5 rounded-[12px] sm:pl-3">
              <Avatar name={name} size={36} />
              <span className="hidden max-w-[160px] truncate text-[15px] font-medium text-ink md:block">
                {name}
              </span>
            </Link>
          </div>
        </header>
        <main className={`mt-7 ${flat ? "" : "font-sans"}`}>
          <Outlet />
        </main>
      </div>
    </div>
  );
}
