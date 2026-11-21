import { Link } from "react-router-dom";
import { Logo } from "../components/Logo";

export function NotFoundPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center gap-6 bg-page px-6 text-center">
      <Logo />
      <h1 className="text-[24px] font-medium text-ink">Không tìm thấy trang</h1>
      <Link
        to="/"
        className="inline-flex h-[42px] items-center rounded-full bg-ink px-5 text-[13px] font-medium text-white"
      >
        Về Dashboard
      </Link>
    </div>
  );
}
