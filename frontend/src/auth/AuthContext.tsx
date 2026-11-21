import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import * as authApi from "../api/auth";
import {
  clearAccessToken,
  getAccessToken,
  setAccessToken,
  subscribeUnauthorized,
} from "../api/client";
import type { UserOut } from "../api/types";
import {
  AuthContext,
  type AuthContextValue,
  type SessionEndReason,
} from "./useAuth";

const AUTH_ME_QUERY_KEY = ["auth", "me"] as const;

export function AuthProvider({ children }: { children: ReactNode }) {
  const queryClient = useQueryClient();
  const [hasToken, setHasToken] = useState<boolean>(() =>
    Boolean(getAccessToken())
  );
  const [sessionEndReason, setSessionEndReason] =
    useState<SessionEndReason | null>(null);

  const meQuery = useQuery<UserOut>({
    queryKey: AUTH_ME_QUERY_KEY,
    queryFn: authApi.getMe,
    enabled: hasToken,
    retry: false,
  });
  const { refetch: refetchMe } = meQuery;

  // Xoá toàn bộ cache để dữ liệu của người dùng trước không lộ sang phiên sau.
  const resetSession = useCallback(() => {
    setHasToken(false);
    void queryClient.cancelQueries();
    queryClient.clear();
  }, [queryClient]);

  useEffect(() => {
    return subscribeUnauthorized(() => {
      setSessionEndReason("expired");
      resetSession();
    });
  }, [resetSession]);

  const completeLogin = useCallback(
    (token: string, remember = true) => {
      setAccessToken(token, remember);
      setSessionEndReason(null);
      setHasToken(true);
      void queryClient.invalidateQueries({ queryKey: AUTH_ME_QUERY_KEY });
    },
    [queryClient]
  );

  const logout = useCallback(() => {
    clearAccessToken();
    setSessionEndReason("logout");
    resetSession();
  }, [resetSession]);

  const refetchUser = useCallback(async (): Promise<void> => {
    if (!getAccessToken()) {
      resetSession();
      return;
    }
    await refetchMe();
  }, [refetchMe, resetSession]);

  const value = useMemo<AuthContextValue>(() => {
    const user = hasToken ? (meQuery.data ?? null) : null;
    const isAuthenticated = Boolean(hasToken && user);
    const isLoading =
      hasToken &&
      (meQuery.isPending || (meQuery.isFetching && meQuery.data === undefined));
    const isFetching = hasToken && meQuery.isFetching;
    const isError = hasToken && meQuery.isError && !meQuery.isFetching;
    const error: unknown = hasToken ? meQuery.error : null;

    return {
      user,
      isAuthenticated,
      isLoading,
      isFetching,
      isError,
      error,
      sessionEndReason,
      refetchUser,
      completeLogin,
      logout,
    };
  }, [
    completeLogin,
    hasToken,
    logout,
    meQuery.data,
    meQuery.error,
    meQuery.isError,
    meQuery.isFetching,
    meQuery.isPending,
    refetchUser,
    sessionEndReason,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
