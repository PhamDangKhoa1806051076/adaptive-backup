import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";

export function NotFoundPage() {
  return (
    <div className="liquid-glass-canvas flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="liquid-glass-card flex flex-col items-center gap-5 rounded-[28px] px-10 py-10">
        <Logo />
        <h1 className="text-[24px] font-semibold text-ink">Không tìm thấy trang</h1>
        <Link
          to="/"
          className="liquid-glass-thumb inline-flex h-[42px] items-center rounded-full px-6 text-[13px] font-semibold text-white transition hover:brightness-105"
        >
          Về Dashboard
        </Link>
      </div>
    </div>
  );
}
