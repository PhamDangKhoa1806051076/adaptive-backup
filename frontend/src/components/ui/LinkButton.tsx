import { Link } from "react-router-dom";
import type { LinkProps } from "react-router-dom";
import { getButtonClassName } from "./buttonStyles";
import type { ButtonSize, ButtonVariant } from "./buttonStyles";

interface LinkButtonProps extends LinkProps {
  variant?: ButtonVariant;
  size?: ButtonSize;
  fullWidth?: boolean;
}

/** Router link styled identically to the design-system Button variants. */
export function LinkButton({
  variant = "primary",
  size = "md",
  fullWidth = false,
  className = "",
  ...props
}: LinkButtonProps) {
  return (
    <Link
      className={getButtonClassName({ variant, size, fullWidth, className })}
      {...props}
    />
  );
}
