import { useCallback, useState } from "react";

function readFlag(key: string, fallback: boolean): boolean {
  try {
    const raw = window.localStorage.getItem(key);
    if (raw === "1") {
      return true;
    }
    if (raw === "0") {
      return false;
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function writeFlag(key: string, value: boolean): void {
  try {
    window.localStorage.setItem(key, value ? "1" : "0");
  } catch {
    // Bỏ qua nếu storage bị chặn
  }
}

/** Ghi nhớ trạng thái thu gọn/mở rộng của một thanh bên trong localStorage. */
export function usePanelCollapsed(storageKey: string, defaultCollapsed = false) {
  const [collapsed, setCollapsed] = useState(() => readFlag(storageKey, defaultCollapsed));

  const toggle = useCallback(() => {
    setCollapsed((prev) => {
      const next = !prev;
      writeFlag(storageKey, next);
      return next;
    });
  }, [storageKey]);

  return [collapsed, toggle] as const;
}
