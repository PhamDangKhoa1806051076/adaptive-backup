import { Sparkle } from "./Icons";

/** Các ngôi sao trang trí trên băng tím của Dashboard. */
export function BannerSparkles() {
  return (
    <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 w-[52%]">
      <Sparkle size={240} className="absolute right-[13%] top-[-4%] text-brand-glow" />
      <Sparkle size={74} className="absolute bottom-[4%] right-[44%] text-brand-glow" />
      <Sparkle size={150} className="absolute bottom-[-6%] right-[-6%] text-[#6A55E0]" />
    </div>
  );
}
