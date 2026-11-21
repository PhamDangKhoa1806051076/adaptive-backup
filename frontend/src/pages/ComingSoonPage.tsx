import { Link } from "react-router-dom";
import { IconArrowRight } from "../components/Icons";

/** Mục đã có trên thanh bên nhưng hệ thống chưa có dữ liệu / chức năng. */
export function ComingSoonPage({ title, description }: { title: string; description: string }) {
  return (
    <section className="rounded-[22px] bg-white px-6 py-14 text-center sm:px-10">
      <h1 className="text-[24px] font-medium text-ink">{title}</h1>
      <p className="mx-auto mt-3 max-w-[460px] text-[14px] leading-relaxed text-muted">
        {description}
      </p>
      <Link
        to="/thu-vien"
        className="mt-7 inline-flex h-[42px] items-center gap-2 rounded-full bg-ink px-5 text-[13px] font-medium text-white hover:bg-black"
      >
        Xem học liệu đang có <IconArrowRight size={16} />
      </Link>
    </section>
  );
}
