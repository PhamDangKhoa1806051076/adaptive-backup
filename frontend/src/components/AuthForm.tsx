import { useId, useState, type InputHTMLAttributes, type ReactNode } from "react";
import { GoogleMark, IconArrowRight, IconEye, IconEyeOff } from "./Icons";

export function FormHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div>
      <p className="eyebrow text-brand-ink">{eyebrow}</p>
      <h2 className="mt-4 text-[30px] font-semibold leading-tight tracking-[-0.02em] text-ink sm:text-[34px]">
        {title}
      </h2>
      <p className="mt-4 text-[15px] text-muted">{subtitle}</p>
    </div>
  );
}

/** Nút Google: chưa hỗ trợ đăng nhập bằng Google nên để khóa. */
export function GoogleButton({ label }: { label: string }) {
  return (
    <>
      <button
        type="button"
        disabled
        title="Chưa hỗ trợ"
        className="flex h-[52px] w-full cursor-not-allowed items-center justify-center gap-3 rounded-full border border-field bg-white text-[15px] font-medium text-ink"
      >
        <GoogleMark />
        {label}
      </button>
      <div className="my-8 flex items-center gap-4 text-[12px] text-faint">
        <span className="h-px flex-1 bg-line" />
        hoặc dùng email
        <span className="h-px flex-1 bg-line" />
      </div>
    </>
  );
}

interface FieldProps extends InputHTMLAttributes<HTMLInputElement> {
  label: string;
  hint?: ReactNode;
}

export function TextField({ label, hint, ...input }: FieldProps) {
  const id = useId();
  return (
    <div>
      <label htmlFor={id} className="mb-3 block text-[14px] font-medium text-ink">
        {label}
      </label>
      <input id={id} className="field" {...input} />
      {hint}
    </div>
  );
}

export function PasswordField({ label, hint, ...input }: FieldProps) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div>
      <label htmlFor={id} className="mb-3 block text-[14px] font-medium text-ink">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={visible ? "text" : "password"}
          className="field pr-14"
          {...input}
        />
        <button
          type="button"
          onClick={() => setVisible((v) => !v)}
          aria-label={visible ? "Ẩn mật khẩu" : "Hiện mật khẩu"}
          className="absolute right-3 top-1/2 flex h-9 w-9 -translate-y-1/2 items-center justify-center rounded-full text-muted hover:text-ink"
        >
          {visible ? <IconEyeOff size={20} /> : <IconEye size={20} />}
        </button>
      </div>
      {hint}
    </div>
  );
}

export function Checkbox({
  checked,
  onChange,
  children,
}: {
  checked: boolean;
  onChange: (value: boolean) => void;
  children: ReactNode;
}) {
  return (
    <label className="flex cursor-pointer items-start gap-3 text-[13px] text-ink-2">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-px h-4 w-4 shrink-0 cursor-pointer rounded border-field accent-brand"
      />
      <span>{children}</span>
    </label>
  );
}

/** Nút đen bo tròn, có vòng mũi tên bên phải. */
export function SubmitButton({ children, loading }: { children: ReactNode; loading: boolean }) {
  return (
    <button
      type="submit"
      disabled={loading}
      className="relative flex h-[52px] w-full items-center justify-center rounded-full bg-ink text-[15px] font-medium text-white transition hover:bg-black disabled:opacity-70"
    >
      {loading ? "Đang xử lý…" : children}
      <span className="absolute right-2.5 flex h-[34px] w-[34px] items-center justify-center rounded-full bg-white text-ink">
        <IconArrowRight size={16} />
      </span>
    </button>
  );
}

export function FormError({ message }: { message: string | null }) {
  if (!message) return null;
  return (
    <p role="alert" className="rounded-[12px] bg-[#FDEEEE] px-4 py-3 text-[14px] text-[#B3261E]">
      {message}
    </p>
  );
}
