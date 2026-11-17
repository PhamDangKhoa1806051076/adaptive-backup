export type ButtonVariant = "primary" | "secondary" | "outline" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

export const VARIANT_CLASSES: Record<ButtonVariant, string> = {
  primary:
    "bg-accent text-white hover:bg-accent-deep focus-visible:ring-accent shadow-xs",
  secondary:
    "bg-paper-3 text-ink hover:bg-slate-200 focus-visible:ring-slate-400",
  outline:
    "border border-line bg-paper-2 text-ink hover:border-accent hover:text-accent-deep focus-visible:ring-accent",
  danger:
    "bg-rose-600 text-white hover:bg-rose-700 focus-visible:ring-rose-500 shadow-xs",
};

export const SIZE_CLASSES: Record<ButtonSize, string> = {
  sm: "px-3.5 py-1.5 text-[13px]",
  md: "px-4.5 py-2.5 text-[14px]",
  lg: "px-5.5 py-3 text-[15px]",
};

const BASE_BUTTON_CLASSES =
  "inline-flex items-center justify-center gap-2 rounded-xl font-semibold transition-all duration-150 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-60 cursor-pointer";

export interface GetButtonClassNameOptions {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
  className?: string;
}

/** Build the Tailwind class string shared by Button and LinkButton. */
export function getButtonClassName({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
}: GetButtonClassNameOptions = {}): string {
  return [
    BASE_BUTTON_CLASSES,
    VARIANT_CLASSES[variant],
    SIZE_CLASSES[size],
    fullWidth ? "w-full" : "",
    className.trim(),
  ]
    .filter(Boolean)
    .join(" ");
}
