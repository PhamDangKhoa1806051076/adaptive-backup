import type { ReactNode } from "react";

type AlertVariant = "error" | "success" | "info" | "warning";

interface AlertProps {
  variant?: AlertVariant;
  title?: string;
  children: ReactNode;
  action?: ReactNode;
  className?: string;
}

const VARIANT_CLASSES: Record<AlertVariant, string> = {
  error: "border-rose-200 bg-rose-50/90 text-rose-900",
  success: "border-emerald-200 bg-sage-soft text-emerald-900",
  info: "border-accent/25 bg-accent-soft/75 text-ink",
  warning: "border-gold/35 bg-gold-soft text-amber-900",
};

const ICON_COLOR_CLASSES: Record<AlertVariant, string> = {
  error: "text-rose-600",
  success: "text-sage",
  info: "text-accent",
  warning: "text-gold",
};

function AlertIcon({ variant }: { variant: AlertVariant }) {
  if (variant === "success") {
    return (
      <svg
        className={`h-5 w-5 shrink-0 ${ICON_COLOR_CLASSES[variant]}`}
        viewBox="0 0 20 20"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 100-16 8 8 0 000 16zm3.857-9.809a.75.75 0 00-1.214-.882l-3.483 4.79-1.88-1.88a.75.75 0 10-1.06 1.061l2.5 2.5a.75.75 0 001.137-.089l4-5.5z"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  if (variant === "error") {
    return (
      <svg
        className={`h-5 w-5 shrink-0 ${ICON_COLOR_CLASSES[variant]}`}
        viewBox="0 0 20 20"
        fill="currentColor"
        aria-hidden="true"
      >
        <path
          fillRule="evenodd"
          d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
          clipRule="evenodd"
        />
      </svg>
    );
  }

  return (
    <svg
      className={`h-5 w-5 shrink-0 ${ICON_COLOR_CLASSES[variant]}`}
      viewBox="0 0 20 20"
      fill="currentColor"
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-7-4a1 1 0 11-2 0 1 1 0 012 0zM9 9a.75.75 0 000 1.5h.253a.25.25 0 01.244.304l-.459 2.066A1.75 1.75 0 0010.747 15H11a.75.75 0 000-1.5h-.253a.25.25 0 01-.244-.304l.459-2.066A1.75 1.75 0 009.253 9H9z"
        clipRule="evenodd"
      />
    </svg>
  );
}

export function Alert({
  variant = "info",
  title,
  children,
  action,
  className = "",
}: AlertProps) {
  return (
    <div
      role={variant === "error" ? "alert" : "status"}
      className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${VARIANT_CLASSES[variant]} ${className}`.trim()}
    >
      <div className="mt-0.5">
        <AlertIcon variant={variant} />
      </div>
      <div className="min-w-0 flex-1">
        {title ? <p className="font-semibold">{title}</p> : null}
        <div className={title ? "mt-0.5" : ""}>{children}</div>
      </div>
      {action ? <div className="shrink-0">{action}</div> : null}
    </div>
  );
}
