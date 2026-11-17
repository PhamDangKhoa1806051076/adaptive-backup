import { useId, type InputHTMLAttributes } from "react";

interface InputProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  error?: string;
  helperText?: string;
}

export function Input({
  id,
  label,
  error,
  helperText,
  required,
  className = "",
  ...props
}: InputProps) {
  const generatedId = useId();
  const inputId = id ?? generatedId;
  const errorId = `${inputId}-error`;
  const helperId = `${inputId}-helper`;

  const describedBy = error
    ? errorId
    : helperText
      ? helperId
      : undefined;

  return (
    <div className="w-full">
      <label
        htmlFor={inputId}
        className="mono-label mb-1.5 block !text-[10.5px] !text-ink-2"
      >
        {label}
        {required ? (
          <span className="ml-1 text-rose-500" aria-hidden="true">
            *
          </span>
        ) : null}
      </label>
      <input
        id={inputId}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`block w-full rounded-xl border bg-paper-2 px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-3/70 transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-paper-3 disabled:text-ink-3 ${
          error
            ? "border-rose-400 focus:border-rose-500 focus:ring-rose-500/20"
            : "border-line focus:border-accent focus:ring-accent/20"
        } ${className}`.trim()}
        {...props}
      />
      {error ? (
        <p id={errorId} role="alert" className="mt-1.5 text-xs font-medium text-rose-600">
          {error}
        </p>
      ) : helperText ? (
        <p id={helperId} className="mt-1.5 font-mono text-[11px] text-ink-3">
          {helperText}
        </p>
      ) : null}
    </div>
  );
}
