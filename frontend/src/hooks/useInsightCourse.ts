import { useQueries } from "@tanstack/react-query";
import { useSearchParams } from "react-router-dom";
import { useCourses } from "../api/content";

type State = "none" | "insufficient_data" | "ready";

/**
 * Khóa đang xem trên trang kết quả AI (?khoa=id). Mặc định ưu tiên khóa đã có kết quả,
 * rồi khóa đã thử phân tích, rồi khóa đầu tiên.
 */
export function useInsightCourse(
  queryKey: string,
  fetcher: (courseId: number) => Promise<{ state: State }>
) {
  const courses = useCourses();
  const [params, setParams] = useSearchParams();
  const list = courses.data ?? [];
  const results = useQueries({
    queries: list.map((c) => ({ queryKey: [queryKey, c.id], queryFn: () => fetcher(c.id) })),
  });
  const state = (i: number): State => results[i].data?.state ?? "none";
  const fallback = results.some((r) => r.isPending)
    ? undefined
    : (list.find((_, i) => state(i) === "ready") ??
      list.find((_, i) => state(i) !== "none") ??
      list[0]);
  const selected = list.find((c) => String(c.id) === params.get("khoa")) ?? fallback;
  return {
    courses,
    list,
    selected,
    select: (id: number) => setParams({ khoa: String(id) }, { replace: true }),
  };
}
