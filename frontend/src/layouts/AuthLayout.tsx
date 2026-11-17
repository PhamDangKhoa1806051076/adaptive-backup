import type { ReactNode } from "react";
import { Outlet } from "react-router-dom";

interface AuthLayoutProps {
  children?: ReactNode;
}

const POINTS: ReadonlyArray<[string, string]> = [
  ["01", "5 chương · 10 bài ngữ pháp Part 5–6"],
  ["02", "Bài giảng, bài tập và luyện theo năng lực"],
  ["03", "Theo dõi mức thành thạo từng kỹ năng"],
];

export function AuthLayout({ children }: AuthLayoutProps) {
  return (
    <div className="min-h-screen bg-paper text-ink">
      <div className="mx-auto grid min-h-screen max-w-[1180px] items-center gap-12 px-5 py-12 sm:px-8 lg:grid-cols-[1.2fr_1fr]">
        <div className="hidden lg:block">
          <div className="font-serif text-3xl font-semibold tracking-tight">
            adaptive<span className="text-accent">.</span>
          </div>
          <span className="kicker mt-14">TOEIC Reading · Part 5–6</span>
          <h1 className="mt-5 font-serif text-[3.4rem] leading-[1.05] font-medium tracking-tight">
            Học đúng phần
            <br />
            <em className="font-normal text-accent italic">bạn còn yếu</em>.
          </h1>
          <ol className="mt-10 max-w-md border-t border-line">
            {POINTS.map(([no, text]) => (
              <li
                key={no}
                className="flex items-baseline gap-5 border-b border-line py-3.5"
              >
                <span className="font-serif text-lg text-accent italic">{no}</span>
                <span className="text-ink-2">{text}</span>
              </li>
            ))}
          </ol>
        </div>
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 text-center font-serif text-3xl font-semibold tracking-tight lg:hidden">
            adaptive<span className="text-accent">.</span>
          </div>
          {children ?? <Outlet />}
        </div>
      </div>
    </div>
  );
}
