/** Ảnh đại diện bằng chữ cái đầu (chưa có ảnh người dùng). */
export function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  const first = parts[0]?.[0] ?? "";
  const last = parts.length > 1 ? (parts[parts.length - 1]?.[0] ?? "") : "";
  return (first + last).toUpperCase();
}

/** Tên gọi: chữ cuối của họ tên tiếng Việt ("Nguyễn Văn An" → "An"). */
export function givenName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  return parts[parts.length - 1] ?? name;
}
