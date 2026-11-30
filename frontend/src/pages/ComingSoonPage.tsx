import { Link } from "react-router-dom";
import { IconArrowRight } from "../components/Icons";

/** Mục đã có trên thanh bên nhưng hệ thống chưa có dữ liệu / chức năng. */
export function ComingSoonPage({ title, description }: { title: string; description: string }) {
  return (
    <section className="liquid-glass-card rounded-[24px] px-6 py-14 text-center sm:px-10">
      <h1 className="text-[24px] font-semibold text-ink">{title}</h1>
      <p className="mx-auto mt-3 max-w-[460px] text-[14px] leading-relaxed text-muted">
        {description}
      </p>
      <Link
        to="/thu-vien"
        className="liquid-glass-thumb mt-7 inline-flex h-[42px] items-center gap-2 rounded-full px-5 text-[13px] font-semibold text-white transition hover:brightness-105"
      >
        Xem học liệu đang có <IconArrowRight size={16} />
      </Link>
    </section>
  );
}
