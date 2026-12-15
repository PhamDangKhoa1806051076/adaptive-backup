import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { IconArrowRight, Sparkle } from "../components/Icons";
import { Logo } from "../components/Logo";

interface Slide {
  title: [string, string];
  tag: string;
  image: string;
}

const SLIDES: Slide[] = [
  {
    title: ["Tiềm năng của bạn.", "Con đường rõ ràng hơn."],
    tag: "SQL cơ bản",
    image: "/images/auth-1.jpg",
  },
  {
    title: ["Mục tiêu lớn.", "Theo cách của riêng bạn."],
    tag: "TOEIC Reading",
    image: "/images/auth-2.jpg",
  },
];

interface AuthLayoutProps {
  /** Slide hiện ở bảng tím khi mở trang (0: đăng nhập, 1: tạo tài khoản). */
  initialSlide?: number;
  topRight: ReactNode;
  children: ReactNode;
}

export function AuthLayout({ initialSlide = 0, topRight, children }: AuthLayoutProps) {
  const [index, setIndex] = useState(initialSlide);
  const slide = SLIDES[index] ?? SLIDES[0]!;
  const next = () => setIndex((i) => (i + 1) % SLIDES.length);

  return (
    <div className="liquid-glass-canvas flex min-h-screen p-3 sm:p-6">
      {/* Bảng tím bên trái */}
      <aside className="relative hidden w-[45%] max-w-[660px] shrink-0 flex-col overflow-hidden rounded-[28px] border border-white/25 bg-gradient-to-br from-[#8370f0] via-brand to-[#5a45d4] px-[42px] pb-7 pt-7 text-white shadow-[0_24px_54px_-18px_rgb(91_71_214/0.55)] lg:flex">
        <Sparkle
          size={170}
          className="pointer-events-none absolute right-[18px] top-[52px] text-brand-glow"
        />
        <Link to="/login" aria-label="luma" className="relative z-10 w-fit">
          <Logo tone="light" />
        </Link>

        <div className="relative z-10 mt-[96px]">
          <p className="eyebrow text-white/90">Trải nghiệm học tập xoay quanh bạn</p>
          <h1 className="mt-5 text-[42px] font-semibold leading-[1.15] tracking-[-0.02em] xl:text-[44px]">
            {slide.title[0]}
            <br />
            {slide.title[1]}
          </h1>
          <p className="mt-7 max-w-[380px] text-[16px] leading-[1.45] text-[#E7E1FF]">
            Hiểu cách bạn học. Thấy bước tiếp theo.
            <br />
            Rèn những kỹ năng giúp bạn tiến lên.
          </p>
        </div>

        {/* Ảnh + 2 thẻ nổi; tỉ lệ khung cố định để thẻ luôn đúng vị trí trên ảnh */}
        <div className="relative z-10 mt-10 aspect-[560/395] w-full">
          <img
            src={slide.image}
            alt=""
            className="absolute inset-x-0 top-[7.3%] h-[78.2%] w-full rounded-[22px] bg-brand-deep object-cover"
          />
          <div className="absolute right-[4.3%] top-0 flex w-[43.6%] min-w-[220px] items-center gap-3 rounded-[16px] bg-white px-3.5 py-3 text-ink shadow-[0_8px_24px_rgb(24_23_31/0.12)]">
            <img
              src="/images/avatar-guide.png"
              alt=""
              className="h-9 w-9 shrink-0 rounded-full object-cover"
            />
            <div className="min-w-0">
              <p className="truncate text-[13px] font-medium">Lộ trình riêng cho bạn</p>
              <p className="truncate text-[11px] text-muted">Cho bước tiến tiếp theo</p>
            </div>
          </div>
          <div className="absolute left-[4.1%] right-[4.1%] top-[64.3%] flex items-end justify-between gap-4 rounded-[16px] bg-white px-5 pb-5 pt-4 text-ink shadow-[0_8px_24px_rgb(24_23_31/0.12)]">
            <div className="min-w-0">
              <span className="eyebrow inline-block rounded-full bg-brand-soft px-2.5 py-1 text-[9px] text-brand-ink">
                {slide.tag}
              </span>
              <p className="mt-2.5 text-[18px] font-medium leading-snug">
                Biến tò mò thành năng lực.
              </p>
              <p className="mt-2 text-[11px] text-muted">
                Một bước tiếp theo rõ ràng. Theo nhịp của bạn.
              </p>
            </div>
            <button
              type="button"
              onClick={next}
              aria-label="Xem ảnh tiếp theo"
              className="flex h-[42px] w-[42px] shrink-0 items-center justify-center rounded-full bg-ink text-white transition hover:bg-black"
            >
              <IconArrowRight size={18} />
            </button>
          </div>
        </div>

        <div className="relative z-10 mt-auto pt-12">
          <p className="text-[20px] leading-[1.35]">
            Học tập thích ứng với bạn.
            <br />
            Không phải ngược lại.
          </p>
          <div className="mt-7 flex items-center justify-between">
            <p className="eyebrow text-[10px] text-white/90">
              Cá nhân hóa bởi AI. Dẫn dắt bởi bạn.
            </p>
            <div className="flex items-center gap-1.5">
              {SLIDES.map((s, i) => (
                <button
                  key={s.tag}
                  type="button"
                  onClick={() => setIndex(i)}
                  aria-label={`Ảnh ${i + 1}`}
                  aria-current={i === index}
                  className={`h-1 rounded-full transition-all ${
                    i === index ? "w-6 bg-white" : "w-1.5 bg-white/60"
                  }`}
                />
              ))}
            </div>
          </div>
        </div>
      </aside>

      {/* Biểu mẫu bên phải */}
      <main className="flex min-w-0 flex-1 flex-col px-3 pt-3 sm:px-8 lg:px-12 xl:pl-[138px] xl:pr-[56px]">
        <div className="flex items-center justify-between gap-4">
          <Link to="/login" className="lg:hidden" aria-label="luma">
            <Logo />
          </Link>
          <div className="ml-auto text-[14px] text-muted">{topRight}</div>
        </div>
        <div className="flex flex-1 items-center py-8">
          <div className="liquid-glass-card w-full max-w-[496px] rounded-[28px] p-6 sm:p-8">
            {children}
          </div>
        </div>
        <footer className="flex flex-wrap items-center justify-between gap-3 pb-2 text-[12px] text-faint">
          <span>© 2026 Luma Learning</span>
          <span className="flex gap-4">
            <span>Chính sách bảo mật</span>
            <span>Điều khoản dịch vụ</span>
          </span>
        </footer>
      </main>
    </div>
  );
}
