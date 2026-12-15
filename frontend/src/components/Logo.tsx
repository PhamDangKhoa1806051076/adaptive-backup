import { Sparkle } from "./Icons";

/** Logo luma. tone="light": dùng trên nền tím; compact: chỉ hiện biểu tượng khi thu gọn thanh bên. */
export function Logo({
  tone = "dark",
  compact = false,
}: {
  tone?: "dark" | "light";
  compact?: boolean;
}) {
  const light = tone === "light";
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        className={`flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full ${
          light ? "bg-white text-brand" : "bg-brand text-white"
        }`}
      >
        <Sparkle size={20} />
      </span>
      {!compact && (
        <span
          className={`text-[28px] font-medium leading-none tracking-[-0.02em] ${
            light ? "text-white" : "text-ink"
          }`}
        >
          luma
        </span>
      )}
    </span>
  );
}
