import { extractApiErrorMessage } from "../../api/errors";
import { useStartUnitTest } from "../../lib/useStartUnitTest";
import {
  type ChapterView,
  UNIT_TEST_PASS_PERCENT,
  UNIT_TEST_SIZE,
} from "../../lib/course";
import { Check } from "../ui/concept";

/** Kết quả kiểm tra chương: "Đạt 9/10", "6/10" hoặc "Chưa làm". */
export function UnitTestBadge({ chapter }: { chapter: ChapterView }) {
  const t = chapter.test;
  if (!t) {
    return <span className="font-mono text-[10.5px] text-ink-3">Chưa làm</span>;
  }
  return t.passed ? (
    <span className="inline-flex items-center gap-1 font-mono text-[10.5px] text-accent-deep">
      <Check /> Đạt {t.best_correct}/{t.best_total}
    </span>
  ) : (
    <span className="font-mono text-[10.5px] text-gold">
      {t.best_correct}/{t.best_total} · cần {UNIT_TEST_PASS_PERCENT}%
    </span>
  );
}

/** Dòng "Kiểm tra chương" cuối mỗi chương trong tab Bài học. */
export function UnitTestRow({
  chapter,
  subjectId,
}: {
  chapter: ChapterView;
  subjectId: number;
}) {
  const start = useStartUnitTest(subjectId);
  if (chapter.unitId === null) return null;
  const unitId = chapter.unitId;
  return (
    <div className="flex flex-wrap items-center gap-3 border-t border-line-soft bg-paper/60 py-2.5 pr-5 pl-16">
      <span className="inline-flex h-[18px] w-[18px] flex-none items-center justify-center rounded-[4px] border border-accent/50 font-mono text-[9px] text-accent-deep">
        KT
      </span>
      <span className="min-w-0 flex-1">
        <span className="text-[14.5px] font-medium">Kiểm tra chương</span>
        <span className="ml-2 font-mono text-[10.5px] text-ink-3">
          {UNIT_TEST_SIZE} câu · đạt từ {UNIT_TEST_PASS_PERCENT}%
        </span>
        {start.isError ? (
          <span className="ml-2 text-[12px] text-rose-700">
            {extractApiErrorMessage(
              start.error,
              "Không tạo được bài kiểm tra.",
            )}
          </span>
        ) : null}
      </span>
      <UnitTestBadge chapter={chapter} />
      <button
        type="button"
        disabled={start.isPending}
        onClick={() => start.mutate(unitId)}
        className="cursor-pointer rounded-full border border-accent px-3 py-1 font-mono text-[10.5px] text-accent-deep hover:bg-accent-soft disabled:opacity-50"
      >
        {start.isPending ? "Đang tạo…" : chapter.test ? "Làm lại" : "Làm bài"}
      </button>
    </div>
  );
}

/** Danh sách kiểm tra chương ở tab Kiểm tra. */
export function UnitTestList({
  chapters,
  subjectId,
}: {
  chapters: ChapterView[];
  subjectId: number;
}) {
  const start = useStartUnitTest(subjectId);
  const list = chapters.filter((c) => c.unitId !== null);
  if (list.length === 0) return null;
  const passed = list.filter((c) => c.test?.passed).length;
  return (
    <section className="mb-12">
      <div className="mb-4 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="font-serif text-[1.7rem] leading-tight font-medium">
            Kiểm tra{" "}
            <em className="font-normal text-accent italic">từng chương</em>
          </h2>
          <p className="mt-1 text-ink-2">
            {UNIT_TEST_SIZE} câu mỗi chương · đạt từ {UNIT_TEST_PASS_PERCENT}% ·
            bài đã thành thạo trong chương được nâng lên mức Vững
          </p>
        </div>
        <span className="font-mono text-[11px] text-ink-2">
          Đã đạt {passed}/{list.length} chương
        </span>
      </div>
      {start.isError ? (
        <p className="mb-3 text-sm text-rose-700">
          {extractApiErrorMessage(start.error, "Không tạo được bài kiểm tra.")}
        </p>
      ) : null}
      <div className="panel overflow-hidden">
        {list.map((c) => (
          <div
            key={c.no}
            className="flex flex-wrap items-center gap-4 border-b border-line-soft px-5 py-3.5 last:border-b-0"
          >
            <span className="w-7 font-serif text-[1.35rem] leading-none text-accent/40 italic">
              {String(c.no).padStart(2, "0")}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block font-serif text-[1.1rem] leading-snug font-medium">
                {c.title}
              </span>
              <span className="font-mono text-[10.5px] text-ink-3">
                {c.skills.map((s) => s.short).join(" · ")}
              </span>
            </span>
            <span className="w-32 text-right">
              <UnitTestBadge chapter={c} />
              {c.test ? (
                <span className="block font-mono text-[10px] text-ink-3">
                  {c.test.attempts} lần làm
                </span>
              ) : null}
            </span>
            <button
              type="button"
              disabled={start.isPending}
              onClick={() => c.unitId !== null && start.mutate(c.unitId)}
              className="cursor-pointer rounded-full border border-accent px-3.5 py-1.5 font-mono text-[11px] text-accent-deep hover:bg-accent-soft disabled:opacity-50"
            >
              {c.test ? "Làm lại" : "Làm bài"}
            </button>
          </div>
        ))}
      </div>
    </section>
  );
}
