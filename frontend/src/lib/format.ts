export function formatDateTimeHCM(isoDateString: string): string {
  const parsedDate = new Date(isoDateString);
  if (Number.isNaN(parsedDate.getTime())) {
    return isoDateString;
  }
  return new Intl.DateTimeFormat("vi-VN", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Asia/Ho_Chi_Minh",
  }).format(parsedDate);
}

export function toPercentage(probability: number): number {
  return Math.max(0, Math.min(100, Math.round(probability * 100)));
}
