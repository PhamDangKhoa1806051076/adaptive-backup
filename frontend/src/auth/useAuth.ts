import { createContext, useContext } from "react";
import type { UserOut } from "../api/types";

export type SessionEndReason = "logout" | "expired";

export interface AuthContextValue {
  user: UserOut | null;
  isAuthenticated: boolean;
  isLoading: boolean;
  isFetching: boolean;
  isError: boolean;
  error: unknown;
  /**
   * Lý do phiên gần nhất kết thúc: "logout" khi người dùng tự đăng xuất,
   * "expired" khi API trả 401 (token hết hạn/không hợp lệ), null nếu chưa có.
   */
  sessionEndReason: SessionEndReason | null;
  refetchUser: () => Promise<void>;
  completeLogin: (token: string, remember?: boolean) => void;
  logout: () => void;
}

export const AuthContext = createContext<AuthContextValue | null>(null);

export function useAuth(): AuthContextValue {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error("useAuth phải được sử dụng bên trong AuthProvider.");
  }
  return context;
}
