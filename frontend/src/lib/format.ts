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
  const maxPercent = probability < 1 ? 99 : 100;
  return Math.max(0, Math.min(maxPercent, Math.round(probability * 100)));
}

export function formatDurationMMSS(totalSeconds: number): string {
  const clamped = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(clamped / 60);
  const seconds = clamped % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}
