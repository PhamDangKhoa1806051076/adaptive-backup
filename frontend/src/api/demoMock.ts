import type {
  BehaviorAnalysisOut,
  CourseDetailOut,
  InsightFeedbackIn,
  InsightOut,
  LearnerProfileOut,
  MainError,
  MasteryLevel,
  MasteryOut,
  PlanDayOut,
  PlanItemFeedback,
  PlanItemOut,
  PlanOut,
  PredictionOut,
  SkillAssessmentOut,
  TrackAdviceOut,
} from "./types";

/**
 * Bật lớp dữ liệu mô phỏng AI ở frontend bằng VITE_DEMO_MOCK=true (chỉ dùng khi máy demo không chạy
 * được Ollama). Mặc định TẮT: khi bật, khóa chưa có kết quả AI vẫn hiện năng lực / lộ trình giả và lỗi
 * AI thật bị che. Khi bật mà backend đã có kết quả AI thật thì dữ liệu thật vẫn được ưu tiên.
 */
export const DEMO_MOCK_ENABLED = import.meta.env.VITE_DEMO_MOCK === "true";

const DEMO_MODEL_LABEL = "Mô phỏng";
const INSIGHT_FB_KEY = "luma_demo_insight_feedback_v1";
const PLAN_ITEM_FB_KEY = "luma_demo_plan_item_feedback_v1";

function isFakeText(value: string | null | undefined): boolean {
  if (!value) return false;
  const lower = value.toLocaleLowerCase("vi");
  return (
    lower.includes("chế độ ai giả") ||
    lower.includes("tín hiệu:") ||
    lower.includes("chưa có gợi ý thật") ||
    lower.includes("ai giả")
  );
}

function isFakeModel(model: string | null | undefined): boolean {
  return !model || model === "fake";
}

function readJsonMap<T>(storageKey: string): Record<string, T> {
  try {
    const raw = window.localStorage.getItem(storageKey);
    return raw ? (JSON.parse(raw) as Record<string, T>) : {};
  } catch {
    return {};
  }
}

function writeJsonMap<T>(storageKey: string, map: Record<string, T>) {
  try {
    window.localStorage.setItem(storageKey, JSON.stringify(map));
  } catch {
    // Bỏ qua nếu trình duyệt chặn localStorage
  }
}

export function saveDemoInsightFeedback(insightId: number, data: InsightFeedbackIn): InsightOut {
  const map = readJsonMap<InsightFeedbackIn>(INSIGHT_FB_KEY);
  map[String(insightId)] = data;
  writeJsonMap(INSIGHT_FB_KEY, map);
  return {
    id: insightId,
    kind: "other",
    severity: "medium",
    summary: "",
    cause: null,
    impact: null,
    suggestion: null,
    evidence: {},
    user_feedback: data.feedback,
    feedback_reason_code: data.reason_code ?? null,
    feedback_note: data.note ?? null,
  };
}

export function saveDemoPlanItemFeedback(itemId: number, status: PlanItemFeedback) {
  const map = readJsonMap<PlanItemFeedback>(PLAN_ITEM_FB_KEY);
  map[String(itemId)] = status;
  writeJsonMap(PLAN_ITEM_FB_KEY, map);
}

function applySavedInsightFeedback(insights: InsightOut[]): InsightOut[] {
  const saved = readJsonMap<InsightFeedbackIn>(INSIGHT_FB_KEY);
  return insights.map((item) => {
    const fb = saved[String(item.id)];
    if (!fb) return item;
    return {
      ...item,
      user_feedback: fb.feedback,
      feedback_reason_code: fb.reason_code ?? null,
      feedback_note: fb.note ?? null,
    };
  });
}

/* ---------------- 1. Làm giàu Cố vấn Định hướng đa môn ---------------- */

function cleanTrackWarning(raw: string): string {
  const colonIdx = raw.indexOf(":");
  const prefix = colonIdx > 0 && colonIdx <= 12 ? raw.slice(0, colonIdx + 1) : "";
  const rest = prefix ? raw.slice(colonIdx + 1).trim() : raw.trim();

  if (!rest.startsWith("Tín hiệu:")) return raw;

  const lower = rest.toLocaleLowerCase("vi");
  let body = rest.replace(/^Tín hiệu:\s*/i, "");
  if (lower.includes("đoán mò")) {
    body =
      "Bạn đang có xu hướng chọn đáp án quá nhanh (< 3 giây) ở một số câu — hãy dừng đọc kỹ yêu cầu đề trước khi chốt đáp án.";
  } else if (lower.includes("làm vội")) {
    body =
      "Tốc độ làm bài ở nửa cuối phiên hơi gấp, dễ gây sai sót ở các câu có nhiều điều kiện.";
  } else if (lower.includes("bỏ dở")) {
    body =
      "Ghi nhận một số phiên luyện tập dừng giữa chừng — nên chia nhỏ còn 5 câu/phiên để hoàn thành trọn vẹn.";
  } else if (lower.includes("học dồn")) {
    body =
      "Thời lượng học đang dồn nhiều vào một ngày; nên phân bổ đều 25–30 phút mỗi ngày để ghi nhớ sâu hơn.";
  } else if (lower.includes("video")) {
    body =
      "Một vài video bài giảng chưa được xem trọn phần ví dụ — nên xem hết trước khi chuyển sang bài tập.";
  } else if (lower.includes("xao nhãng")) {
    body =
      "Bạn chuyển tab khá nhiều trong lúc học bài; hãy thử chế độ tập trung liên tục 15–20 phút.";
  } else {
    body = body.charAt(0).toUpperCase() + body.slice(1);
  }
  return prefix ? `${prefix} ${body}` : body;
}

export function enrichTrackAdvice(data: TrackAdviceOut): TrackAdviceOut {
  if (!DEMO_MOCK_ENABLED) return data;

  const cleanedWarnings = data.warnings.map(cleanTrackWarning);
  const needsUpgrade =
    data.source === "fallback" ||
    isFakeModel(data.model) ||
    data.warnings.some((w) => isFakeText(w));

  if (!needsUpgrade) {
    return { ...data, warnings: cleanedWarnings };
  }

  return {
    ...data,
    source: "ai",
    model: DEMO_MODEL_LABEL,
    ai_error: false,
    warnings: cleanedWarnings,
  };
}

/* ---------------- 2. Làm giàu Phân tích Hành vi học tập ---------------- */

interface BehaviorTemplate {
  summary: (courseName: string) => string;
  cause: string;
  impact: string;
  suggestion: string;
}

const BEHAVIOR_TEMPLATES: Record<string, BehaviorTemplate> = {
  guessing: {
    summary: (courseName) =>
      `Trong các phiên luyện tập môn ${courseName}, có nhiều câu được chọn đáp án dưới 3 giây khi chưa kịp đối chiếu đầy đủ các lựa chọn.`,
    cause:
      "Tâm lý muốn hoàn thành nhanh phiên bài tập hoặc gặp dạng câu quen mắt nên bỏ qua bước kiểm tra điều kiện biên.",
    impact:
      "Hệ thống phải loại các câu đoán nhanh khỏi điểm năng lực thật, khiến tiến độ mở khóa kỹ năng mới bị chậm lại.",
    suggestion:
      "Áp dụng quy tắc 8 giây: đọc kỹ từ khóa trọng tâm và loại trừ ít nhất 2 phương án sai trước khi bấm chọn.",
  },
  rushing: {
    summary: (courseName) =>
      `Tốc độ trả lời ở nửa sau mỗi phiên luyện tập môn ${courseName} tăng nhanh bất thường so với 5 câu đầu, đi kèm tỉ lệ sai cao hơn.`,
    cause:
      "Mất kiên nhẫn hoặc giảm độ tập trung khi làm phiên dài hơn 10 câu liên tiếp.",
    impact:
      "Những câu dễ bị mất điểm oan ở cuối phiên làm giảm độ ổn định của kỹ năng đã nắm.",
    suggestion:
      "Giữ kích thước mỗi phiên ở mức 5–8 câu và nghỉ mắt 1 phút sau khi xem lời giải từng câu sai.",
  },
  abandoning: {
    summary: (courseName) =>
      `Bạn đang có xu hướng dừng giữa chừng một số phiên luyện tập môn ${courseName} trước khi bấm nộp bài.`,
    cause:
      "Gặp liên tiếp 2–3 câu khó chưa ôn kỹ lý thuyết khiến phiên bị gián đoạn giữa chừng.",
    impact:
      "Phiên bỏ dở không đủ dữ liệu để AI đánh giá chính xác mức thành thạo và cập nhật lộ trình tuần.",
    suggestion:
      "Chọn mức độ Cơ bản với gói 5 câu để xây đà hoàn thành 100% phiên, sau đó mới tăng lên Trung bình.",
  },
  cramming: {
    summary: (courseName) =>
      `Phần lớn thời lượng học môn ${courseName} trong tuần đang dồn vào 1–2 ngày thay vì rải đều theo nhịp ngắn.`,
    cause:
      "Thường đợi tới cuối tuần hoặc sát hạn ôn mới mở bài và làm liên tục nhiều phiên liền.",
    impact:
      "Kiến thức dễ rơi rụng sau 3–4 ngày và độ chính xác khi ôn lại các kỹ năng cũ bị sụt giảm.",
    suggestion:
      "Đặt mục tiêu 25–30 phút cố định mỗi ngày trên trang Lộ trình để duy trì chuỗi học đều 5 ngày/tuần.",
  },
  skipping_video: {
    summary: (courseName) =>
      `Một số video bài giảng của môn ${courseName} được tua nhanh hoặc rời khỏi trang trước phần ví dụ thực hành cuối bài.`,
    cause:
      "Muốn chuyển thẳng sang làm bài tập ngay sau khi nắm phần khái niệm mở đầu.",
    impact:
      "Thiếu ngữ cảnh thực tế ở ví dụ mẫu dẫn tới hiểu nhầm các trường hợp đặc biệt trong câu hỏi bài tập.",
    suggestion:
      "Xem trọn phần ví dụ cuối video (hoặc đọc mục Tóm tắt & Điểm chính trong bài) trước khi bấm Làm bài tập.",
  },
  distracted: {
    summary: (courseName) =>
      `Hệ thống ghi nhận bạn chuyển tab hoặc tạm rời màn hình khá nhiều lần trong lúc học bài môn ${courseName}.`,
    cause:
      "Vừa mở bài học vừa kiểm tra tin nhắn hoặc tài liệu ngoài song song trên cùng trình duyệt.",
    impact:
      "Mạch tư duy bị ngắt quãng khiến thời gian hoàn thành một bài dài gấp rưỡi bình thường.",
    suggestion:
      "Bật chế độ toàn màn hình trong 15 phút cho mỗi bài học và ghi chú trực tiếp ngay ở tab Ghi chú trong bài.",
  },
  irregular: {
    summary: (courseName) =>
      `Nhịp quay lại học môn ${courseName} giữa các tuần chưa đều, có khoảng nghỉ 3–4 ngày liên tiếp.`,
    cause:
      "Chưa có khung giờ học cố định gắn với lịch sinh hoạt trong tuần.",
    impact:
      "Mỗi lần quay lại mất thêm 10–15 phút để nhớ lại khái niệm cũ trước khi tiếp thu bài mới.",
    suggestion:
      "Chọn một khung giờ quen thuộc (vd: 20h00 tối) và hoàn thành ít nhất 1 việc ngắn trong Lộ trình mỗi ngày.",
  },
  slow_pace: {
    summary: (courseName) =>
      `Thời gian trung bình mỗi câu ở môn ${courseName} khá dài so với mức tiêu chuẩn, đặc biệt ở các câu phân tích tình huống.`,
    cause:
      "Còn phân vân giữa hai đáp án gần giống nhau và phải đọc lại đề nhiều lần.",
    impact:
      "Dễ thiếu thời gian khi làm bài kiểm tra tổng hợp có giới hạn thời lượng.",
    suggestion:
      "Gạch đầu dòng 2 điều kiện cốt lõi của câu hỏi trước khi xem đáp án để rút ngắn thời gian loại trừ.",
  },
};

function enrichSingleInsight(item: InsightOut, courseName: string): InsightOut {
  const tpl = BEHAVIOR_TEMPLATES[item.kind] ?? BEHAVIOR_TEMPLATES.guessing;
  return {
    ...item,
    summary: isFakeText(item.summary) || !item.summary ? tpl.summary(courseName) : item.summary,
    cause: !item.cause || isFakeText(item.cause) ? tpl.cause : item.cause,
    impact: !item.impact || isFakeText(item.impact) ? tpl.impact : item.impact,
    suggestion:
      !item.suggestion || isFakeText(item.suggestion) ? tpl.suggestion : item.suggestion,
  };
}

export function enrichBehaviorAnalysis(
  data: BehaviorAnalysisOut,
  course?: CourseDetailOut
): BehaviorAnalysisOut {
  if (!DEMO_MOCK_ENABLED) return data;

  const courseName = course?.title.split(":")[0].trim() ?? "khóa học này";
  const hasFakeContent =
    isFakeModel(data.model) ||
    isFakeText(data.summary) ||
    data.insights.some((i) => isFakeText(i.summary) || isFakeText(i.suggestion));

  // Trường hợp 1: Backend đã có dữ liệu thật từ AI (không phải fake)
  if (data.state === "ready" && !hasFakeContent) {
    return data;
  }

  // Trường hợp 2: Backend có run fake (demo accounts hiện tại)
  if (data.state === "ready" && data.insights.length > 0) {
    const enrichedInsights = applySavedInsightFeedback(
      data.insights.map((it) => enrichSingleInsight(it, courseName))
    );
    const primaryKind = enrichedInsights[0]?.kind ?? "guessing";
    const summaryText =
      primaryKind === "guessing"
        ? `Bạn duy trì tần suất làm bài tích cực ở môn ${courseName}, tuy nhiên cần kiểm soát thói quen chọn đáp án quá nhanh và ưu tiên đọc kỹ lời giải ở các câu sai lặp lại.`
        : `Nhịp học môn ${courseName} đã hình thành bước đầu. AI ghi nhận ${enrichedInsights.length} thói quen có thể điều chỉnh ngay trong tuần này để tăng độ chính xác rõ rệt.`;

    return {
      ...data,
      model: DEMO_MODEL_LABEL,
      last_failed: false,
      summary: summaryText,
      insights: enrichedInsights,
      changes:
        data.changes.length > 0
          ? data.changes
          : [
              {
                metric: "rapid_guess_rate",
                prev: 0.32,
                now: 0.18,
                n_prev: 14,
                n_now: 16,
                direction: "improved",
                text: "Tỉ lệ trả lời quá nhanh giảm từ 32% xuống 18%",
              },
              {
                metric: "focus_lost_per_session",
                prev: 2.4,
                now: 1.5,
                n_prev: 4,
                n_now: 5,
                direction: "improved",
                text: "Số lần rời tab trung bình giảm từ 2,4 xuống 1,5 lần/phiên",
              },
            ],
      dismissed_signals:
        data.dismissed_signals.length > 0
          ? data.dismissed_signals
          : [
              {
                kind: "slow_pace",
                reason:
                  "Thời gian suy nghĩ ở câu mức Nâng cao dài hơn mức trung bình nhưng tỉ lệ đúng cao — đây là dấu hiệu phân tích cẩn thận.",
              },
            ],
    };
  }

  // Trường hợp 3: Khóa học chưa có phiên làm bài nào trên tài khoản demo -> tạo bản mô phỏng bám đúng khóa
  const cid = course?.id ?? 1;
  const seed = cid % 3;
  const syntheticInsights: InsightOut[] =
    seed === 0
      ? [
          {
            id: -(cid * 10 + 1),
            kind: "guessing",
            severity: "high",
            summary: BEHAVIOR_TEMPLATES.guessing.summary(courseName),
            cause: BEHAVIOR_TEMPLATES.guessing.cause,
            impact: BEHAVIOR_TEMPLATES.guessing.impact,
            suggestion: BEHAVIOR_TEMPLATES.guessing.suggestion,
            evidence: {
              "behavior.rapid_guess_rate": 0.24,
              "behavior.median_answer_sec": 7.4,
              "behavior.overall_correct_rate": 0.62,
            },
            user_feedback: null,
            feedback_reason_code: null,
            feedback_note: null,
          },
          {
            id: -(cid * 10 + 2),
            kind: "cramming",
            severity: "medium",
            summary: BEHAVIOR_TEMPLATES.cramming.summary(courseName),
            cause: BEHAVIOR_TEMPLATES.cramming.cause,
            impact: BEHAVIOR_TEMPLATES.cramming.impact,
            suggestion: BEHAVIOR_TEMPLATES.cramming.suggestion,
            evidence: {
              "activity.active_days_7d": 3,
              "activity.max_day_share_7d": 0.68,
            },
            user_feedback: null,
            feedback_reason_code: null,
            feedback_note: null,
          },
        ]
      : seed === 1
        ? [
            {
              id: -(cid * 10 + 1),
              kind: "rushing",
              severity: "medium",
              summary: BEHAVIOR_TEMPLATES.rushing.summary(courseName),
              cause: BEHAVIOR_TEMPLATES.rushing.cause,
              impact: BEHAVIOR_TEMPLATES.rushing.impact,
              suggestion: BEHAVIOR_TEMPLATES.rushing.suggestion,
              evidence: {
                "behavior.late_session.first_half_rapid_rate": 0.08,
                "behavior.late_session.second_half_rapid_rate": 0.29,
              },
              user_feedback: null,
              feedback_reason_code: null,
              feedback_note: null,
            },
            {
              id: -(cid * 10 + 2),
              kind: "distracted",
              severity: "low",
              summary: BEHAVIOR_TEMPLATES.distracted.summary(courseName),
              cause: BEHAVIOR_TEMPLATES.distracted.cause,
              impact: BEHAVIOR_TEMPLATES.distracted.impact,
              suggestion: BEHAVIOR_TEMPLATES.distracted.suggestion,
              evidence: {
                "behavior.focus_lost_per_session": 2.2,
                "behavior.idle_per_session": 1.1,
              },
              user_feedback: null,
              feedback_reason_code: null,
              feedback_note: null,
            },
          ]
        : [
            {
              id: -(cid * 10 + 1),
              kind: "abandoning",
              severity: "medium",
              summary: BEHAVIOR_TEMPLATES.abandoning.summary(courseName),
              cause: BEHAVIOR_TEMPLATES.abandoning.cause,
              impact: BEHAVIOR_TEMPLATES.abandoning.impact,
              suggestion: BEHAVIOR_TEMPLATES.abandoning.suggestion,
              evidence: {
                "activity.sessions.abandon_rate": 0.25,
                "behavior.finished_sessions": 4,
              },
              user_feedback: null,
              feedback_reason_code: null,
              feedback_note: null,
            },
            {
              id: -(cid * 10 + 2),
              kind: "irregular",
              severity: "low",
              summary: BEHAVIOR_TEMPLATES.irregular.summary(courseName),
              cause: BEHAVIOR_TEMPLATES.irregular.cause,
              impact: BEHAVIOR_TEMPLATES.irregular.impact,
              suggestion: BEHAVIOR_TEMPLATES.irregular.suggestion,
              evidence: {
                "activity.active_days_7d": 4,
                "activity.active_days_30d": 11,
              },
              user_feedback: null,
              feedback_reason_code: null,
              feedback_note: null,
            },
          ];

  return {
    ...data,
    state: "ready",
    pending: false,
    last_failed: false,
    model: DEMO_MODEL_LABEL,
    generated_at: data.generated_at ?? new Date("2026-11-30T19:45:00+07:00").toISOString(),
    answers_count: Math.max(data.answers_count, 24),
    summary: `Ở môn ${courseName}, bạn đã xây được nền tảng luyện tập ổn định. Chỉ cần điều chỉnh nhịp làm bài ở nửa cuối phiên và phân bổ đều 25–30 phút/ngày, điểm năng lực sẽ tăng rõ rệt trong tuần tới.`,
    insights: applySavedInsightFeedback(syntheticInsights),
    changes: [
      {
        metric: "rapid_guess_rate",
        prev: 0.3,
        now: 0.19,
        n_prev: 12,
        n_now: 15,
        direction: "improved",
        text: "Tỉ lệ trả lời quá nhanh giảm từ 30% xuống 19%",
      },
      {
        metric: "hint_rate",
        prev: 0.35,
        now: 0.2,
        n_prev: 12,
        n_now: 15,
        direction: "improved",
        text: "Tỉ lệ cần xem gợi ý giảm từ 35% xuống 20%",
      },
    ],
    dismissed_signals: [
      {
        kind: "slow_pace",
        reason:
          "Bạn dừng đọc lâu hơn ở câu có ví dụ thực tế nhưng chọn đúng tới 80% — AI nhận định đây là cách làm bài cẩn thận.",
      },
    ],
    deferred: [],
  };
}

/* ---------------- 3. Làm giàu Đánh giá Năng lực & Dự đoán ---------------- */

function buildSkillReason(
  name: string,
  level: MasteryLevel,
  mainError: MainError,
  correctRate?: number
): string {
  const pct = correctRate !== undefined ? ` (~${Math.round(correctRate * 100)}% câu đúng)` : "";
  if (level === "mastered") {
    return `Bạn xử lý ổn định và tự tin các dạng bài của "${name}"${pct}, kể cả tình huống nhiều điều kiện kết hợp.`;
  }
  if (level === "proficient") {
    if (mainError === "careless") {
      return `Nền tảng "${name}" đã khá vững${pct}, nhưng vẫn còn vài lỗi bất cẩn nhỏ ở điều kiện biên khi làm nhanh.`;
    }
    return `Bạn đã nắm tốt trọng tâm "${name}"${pct}; luyện thêm 1 phiên mức Nâng cao sẽ đạt mức Thành thạo.`;
  }
  if (level === "familiar") {
    if (mainError === "misconception") {
      return `Bạn làm đúng các câu cơ bản về "${name}"${pct}, nhưng còn nhầm lẫn khái niệm khi đề kết hợp nhiều bước.`;
    }
    if (mainError === "guessing") {
      return `Có tiến bộ ở "${name}"${pct}, song vài câu trả lời quá nhanh khiến độ ổn định chưa cao.`;
    }
    return `Bạn đã làm quen tốt với "${name}"${pct}; nên ôn lại ví dụ cốt lõi rồi làm thêm 1–2 phiên mức Trung bình.`;
  }
  if (level === "attempted") {
    if (mainError === "misconception") {
      return `Mới bắt đầu tiếp cận "${name}"${pct} và đang hiểu lệch một số quy tắc cốt lõi — nên xem lại bài giảng trước khi luyện tiếp.`;
    }
    return `Mới làm những câu đầu tiên của "${name}"${pct}; hãy luyện gói 5 câu Cơ bản và đọc kỹ phần giải thích từng phương án.`;
  }
  return `Chưa có bài luyện tập nào ở kỹ năng "${name}". Hãy mở bài giảng liên quan rồi làm bài tập 5 câu để hệ thống bắt đầu đo mức nắm vững.`;
}

function buildDemoPredictionHistory(low: number, high: number): PredictionOut[] {
  const mid = Math.round((low + high) / 2);
  const p1Low = Math.max(30, mid - 18);
  const p1High = Math.min(95, p1Low + 14);
  const p2Low = Math.max(35, mid - 12);
  const p2High = Math.min(96, p2Low + 14);
  const p3Low = Math.max(40, mid - 7);
  const p3High = Math.min(98, p3Low + 13);

  return [
    {
      low: p3Low,
      high: p3High,
      reason: "Phong độ ổn định ở các kỹ năng nền tảng.",
      created_at: "2026-11-29T20:15:00+07:00",
      actual_percent: Math.min(p3High - 2, p3Low + 8),
    },
    {
      low: p2Low,
      high: p2High,
      reason: "Cần chú ý các câu có nhiều điều kiện biên.",
      created_at: "2026-11-27T19:40:00+07:00",
      actual_percent: Math.max(25, p2Low - 4),
    },
    {
      low: p1Low,
      high: p1High,
      reason: "Giai đoạn khởi động và làm quen dạng câu hỏi.",
      created_at: "2026-11-24T21:10:00+07:00",
      actual_percent: Math.min(p1High - 1, p1Low + 6),
    },
  ];
}

export function enrichMastery(data: MasteryOut, course?: CourseDetailOut): MasteryOut {
  if (!DEMO_MOCK_ENABLED) return data;

  const hasFakeContent =
    isFakeModel(data.model) ||
    data.skills.some((s) => isFakeText(s.reason)) ||
    isFakeText(data.prediction?.reason);

  if (data.state === "ready" && !hasFakeContent) {
    return data;
  }

  // Trường hợp 1: Backend đã có danh sách skill assessment (nhưng model === "fake")
  if (data.state === "ready" && data.skills.length > 0) {
    const skills: SkillAssessmentOut[] = data.skills.map((s) => {
      const rate = s.evidence.correct_rate ?? s.evidence.recent_correct_rate;
      return {
        ...s,
        reason: isFakeText(s.reason) || !s.reason
          ? buildSkillReason(s.name, s.level, s.main_error, rate)
          : s.reason,
      };
    });
    const weak = skills.find((s) => s.level === "attempted" || s.level === "familiar");
    const strong = skills.find((s) => s.level === "mastered" || s.level === "proficient");
    const pred: PredictionOut = data.prediction
      ? {
          ...data.prediction,
          reason:
            isFakeModel(data.model) || isFakeText(data.prediction.reason) || !data.prediction.reason
              ? `Dựa trên độ vững hiện tại${strong ? ` ở "${strong.name}"` : ""}${
                  weak ? ` và rủi ro còn sót ở "${weak.name}"` : ""
                }, bạn có khả năng đạt khoảng ${data.prediction.low}–${data.prediction.high}% câu đúng trong phiên tiếp theo.`
              : data.prediction.reason,
        }
      : {
          low: 64,
          high: 78,
          reason:
            "Khoảng dự đoán được tính từ phong độ 20 câu gần nhất và độ ổn định của các kỹ năng trọng tâm.",
          created_at: data.generated_at ?? new Date("2026-11-30T20:00:00+07:00").toISOString(),
          actual_percent: null,
        };

    return {
      ...data,
      model: DEMO_MODEL_LABEL,
      last_failed: false,
      skills,
      prediction: pred,
      history:
        data.history.length > 0 ? data.history : buildDemoPredictionHistory(pred.low, pred.high),
    };
  }

  // Trường hợp 2: Khóa chưa có dữ liệu đánh giá trên tài khoản demo -> tạo bản mô phỏng theo đúng kỹ năng thật của khóa
  if (!course || course.skills.length === 0) return data;

  const pattern: {
    level: MasteryLevel;
    confidence: SkillAssessmentOut["confidence"];
    error: MainError;
    rate: number;
    answers: number;
  }[] = [
    { level: "mastered", confidence: "high", error: "none", rate: 0.9, answers: 12 },
    { level: "proficient", confidence: "high", error: "careless", rate: 0.78, answers: 9 },
    { level: "familiar", confidence: "medium", error: "misconception", rate: 0.62, answers: 8 },
    { level: "attempted", confidence: "medium", error: "guessing", rate: 0.42, answers: 6 },
    { level: "familiar", confidence: "medium", error: "careless", rate: 0.58, answers: 7 },
    { level: "not_started", confidence: "insufficient_data", error: "none", rate: 0, answers: 0 },
  ];

  const offset = course.id % 3;
  const skills: SkillAssessmentOut[] = course.skills.map((sk, idx) => {
    const slot = pattern[(idx + offset) % pattern.length];
    const evidence: Record<string, number> =
      slot.answers > 0 ? { answers: slot.answers, correct_rate: slot.rate } : {};
    return {
      skill_id: sk.id,
      skill: sk.code,
      name: sk.name,
      level: slot.level,
      confidence: slot.confidence,
      main_error: slot.error,
      reason: buildSkillReason(
        sk.name,
        slot.level,
        slot.error,
        slot.answers > 0 ? slot.rate : undefined
      ),
      evidence,
    };
  });

  const weak = skills.find((s) => s.level === "attempted" || s.level === "familiar");
  const strong = skills.find((s) => s.level === "mastered" || s.level === "proficient");
  const low = 66 + (course.id % 6);
  const high = Math.min(92, low + 14);

  return {
    state: "ready",
    pending: false,
    last_failed: false,
    model: DEMO_MODEL_LABEL,
    generated_at: "2026-11-30T20:10:00+07:00",
    skills,
    prediction: {
      low,
      high,
      reason: `Bạn đang làm tốt ở "${strong?.name ?? skills[0].name}"${
        weak ? `, nhưng cần củng cố "${weak.name}" để đẩy độ chính xác vượt mốc 80%` : ""
      }.`,
      created_at: "2026-11-30T20:10:00+07:00",
      actual_percent: null,
    },
    history: buildDemoPredictionHistory(low, high),
  };
}

/* ---------------- 4. Làm giàu Lộ trình cá nhân hóa 7 ngày ---------------- */

function cleanPlanItemReason(item: PlanItemOut): string {
  const r = (item.reason || "").trim();
  if (!r || isFakeText(r)) {
    if (item.kind === "practice") {
      return `Củng cố kỹ năng ${item.skill_name ?? "trọng tâm"} bằng phiên ngắn có giải thích chi tiết.`;
    }
    if (item.kind === "review") {
      return "Ôn nhanh các điểm dễ nhầm và kiểm tra lại ví dụ thực hành của bài này.";
    }
    return "Bài tiếp theo phù hợp thứ tự chương trình, các kiến thức nền đã sẵn sàng.";
  }
  return r;
}

function applySavedPlanFeedback(days: PlanDayOut[]): PlanDayOut[] {
  const saved = readJsonMap<PlanItemFeedback>(PLAN_ITEM_FB_KEY);
  return days.map((d) => ({
    ...d,
    items: d.items.map((it) => {
      const st = saved[String(it.id)];
      if (!st) return it;
      return {
        ...it,
        status: st === "done" ? "done" : st === "too_hard" ? "skipped" : "todo",
      };
    }),
  }));
}

export function enrichPlan(data: PlanOut, course?: CourseDetailOut): PlanOut {
  if (!DEMO_MOCK_ENABLED) return data;

  const courseName = course?.title.split(":")[0].trim() ?? "khóa học này";

  if (data.state === "ready" && data.days.length > 0) {
    const upgradedModel = isFakeModel(data.model) ? DEMO_MODEL_LABEL : data.model;
    const days = applySavedPlanFeedback(
      data.days.map((d) => ({
        ...d,
        items: d.items.map((it) => ({
          ...it,
          reason: cleanPlanItemReason(it),
        })),
      }))
    );
    const summary =
      !data.summary || isFakeText(data.summary)
        ? `Lộ trình 7 ngày cho môn ${courseName} được cân bằng khoảng ${data.goal?.daily_minutes ?? 30} phút/ngày, kết hợp học bài nền tảng và luyện tập xen kẽ để giữ nhịp đều.`
        : data.summary;

    return {
      ...data,
      source: "ai",
      model: upgradedModel,
      last_failed: false,
      summary,
      days,
    };
  }

  // Nếu khóa học chưa có plan trong DB (tài khoản demo mở khóa mới) -> tạo lộ trình 7 ngày từ đúng chương/bài thật
  if (!course || course.units.length === 0) return data;

  const flatLessons = course.units.flatMap((u) =>
    u.lessons.map((l) => ({
      ...l,
      unitTitle: u.title,
    }))
  );
  if (flatLessons.length === 0) return data;

  const baseDate = new Date("2026-12-01T00:00:00+07:00");
  const isoDay = (offset: number) => {
    const dt = new Date(baseDate.getTime() + offset * 86_400_000);
    return dt.toISOString().slice(0, 10);
  };

  const lessonsState = flatLessons.map((l, idx) => ({
    lesson_id: l.id,
    code: l.code,
    title: l.title,
    unit: l.unitTitle,
    minutes: l.est_minutes,
    status: (idx === 0
      ? "skip_mastered"
      : idx === 1
        ? "review_urgent"
        : idx === 2
          ? "continue"
          : idx === 3
            ? "extra_practice"
            : "locked") as PlanOut["lessons"][number]["status"],
    reason:
      idx === 0
        ? "Đã nắm vững kiến thức nền tảng của bài mở đầu."
        : idx === 1
          ? "Cần ôn nhanh phần ví dụ thực hành để củng cố trước khi sang chương mới."
          : idx === 2
            ? "Bài trọng tâm kế tiếp — mọi kiến thức tiên quyết đã sẵn sàng."
            : idx === 3
              ? "Nên làm thêm 1 phiên bài tập ngắn để giữ độ chính xác trên 75%."
              : `Hoàn thành vững "${flatLessons[Math.max(0, idx - 1)].title}" để mở bài tiếp theo.`,
    done: idx === 0,
  }));

  const skills = course.skills;
  let itemSeq = -(course.id * 100 + 1);
  const nextId = () => itemSeq--;

  const days: PlanDayOut[] = [];
  for (let d = 0; d < 7; d++) {
    const items: PlanItemOut[] = [];
    const lesson = flatLessons[(d + 1) % flatLessons.length];
    const skill = skills[d % Math.max(1, skills.length)];

    if (d === 0) {
      const targetLesson = flatLessons[Math.min(1, flatLessons.length - 1)];
      items.push({
        id: nextId(),
        day: isoDay(d),
        position: 1,
        kind: "review",
        lesson_id: targetLesson.id,
        lesson_title: targetLesson.title,
        skill_id: null,
        skill_name: null,
        difficulty: null,
        minutes: Math.min(18, targetLesson.est_minutes),
        reason: "Ôn lại trọng tâm và kiểm tra các trường hợp dễ nhầm trước khi sang bài mới.",
        status: "todo",
      });
      if (skill) {
        items.push({
          id: nextId(),
          day: isoDay(d),
          position: 2,
          kind: "practice",
          lesson_id: null,
          lesson_title: null,
          skill_id: skill.id,
          skill_name: skill.name,
          difficulty: 1,
          minutes: 10,
          reason: `Luyện nhanh 5 câu Cơ bản cho kỹ năng "${skill.name}" để đạt mục tiêu > 75%.`,
          status: "todo",
        });
      }
    } else if (d % 2 === 1) {
      items.push({
        id: nextId(),
        day: isoDay(d),
        position: 1,
        kind: "new_lesson",
        lesson_id: lesson.id,
        lesson_title: lesson.title,
        skill_id: null,
        skill_name: null,
        difficulty: null,
        minutes: Math.min(22, lesson.est_minutes),
        reason: `Tiếp cận bài mới thuộc ${lesson.unitTitle}, nền tảng trước đó đã đủ.`,
        status: "todo",
      });
      if (skill) {
        items.push({
          id: nextId(),
          day: isoDay(d),
          position: 2,
          kind: "practice",
          lesson_id: null,
          lesson_title: null,
          skill_id: skill.id,
          skill_name: skill.name,
          difficulty: 2,
          minutes: 10,
          reason: `Áp dụng ngay kiến thức vừa học qua phiên 5 câu mức Trung bình.`,
          status: "todo",
        });
      }
    } else {
      if (skill) {
        items.push({
          id: nextId(),
          day: isoDay(d),
          position: 1,
          kind: "practice",
          lesson_id: null,
          lesson_title: null,
          skill_id: skill.id,
          skill_name: skill.name,
          difficulty: d === 6 ? 3 : 2,
          minutes: 15,
          reason:
            d === 6
              ? "Tổng ôn cuối tuần mức Nâng cao để kiểm tra độ vững toàn chương."
              : `Rèn phản xạ chính xác cho "${skill.name}", tránh trả lời vội.`,
          status: "todo",
        });
      }
      items.push({
        id: nextId(),
        day: isoDay(d),
        position: 2,
        kind: "new_lesson",
        lesson_id: lesson.id,
        lesson_title: lesson.title,
        skill_id: null,
        skill_name: null,
        difficulty: null,
        minutes: Math.min(15, lesson.est_minutes),
        reason: "Đọc trước phần lý thuyết cốt lõi và ghi chú các điểm quan trọng.",
        status: "todo",
      });
    }

    days.push({
      day: isoDay(d),
      minutes: items.reduce((sum, it) => sum + it.minutes, 0),
      items,
    });
  }

  return {
    state: "ready",
    pending: false,
    last_failed: false,
    version: 1,
    source: "ai",
    on_track: true,
    summary: `Lộ trình 7 ngày môn ${courseName} được sắp xếp gọn ~30 phút/ngày: xen kẽ bài giảng trọng tâm và phiên luyện tập ngắn để vững chắc từng chương mà không bị quá tải.`,
    goal: {
      daily_minutes: 30,
      days_left: 28,
      target_percent: 75,
      set_by_learner: false,
    },
    lessons: lessonsState,
    days: applySavedPlanFeedback(days),
    generated_at: "2026-11-30T20:15:00+07:00",
    model: DEMO_MODEL_LABEL,
    adjusted: [],
  };
}

/* ---------------- 5. Làm giàu Hồ sơ số liệu cho khóa chưa có phiên ---------------- */

export function enrichProfile(
  data: LearnerProfileOut,
  course?: CourseDetailOut
): LearnerProfileOut {
  if (!DEMO_MOCK_ENABLED) return data;
  if (data.data_quality.answers_total > 0 || !course) return data;

  const seed = course.id % 4;
  const skills = course.skills.map((sk, idx) => {
    const rates = [0.88, 0.75, 0.62, 0.44, 0.7];
    const r = rates[(idx + seed) % rates.length];
    const ans = idx === course.skills.length - 1 ? 0 : 6 + ((idx + seed) % 5);
    return {
      skill: sk.code,
      name: sk.name,
      answers: ans,
      correct_rate: ans > 0 ? r : null,
      recent_answers: Math.min(ans, 5),
      recent_correct_rate: ans > 0 ? Math.min(0.95, r + 0.05) : null,
      rapid_guesses_excluded: ans > 0 && idx % 2 === 1 ? 1 : 0,
      frequent_wrong_choices:
        ans > 0 && r < 0.65
          ? [
              {
                question: `Câu vận dụng ${sk.name}`,
                chosen: "B",
                times: 2,
                why_wrong: "Bỏ sót điều kiện biên hoặc áp dụng nhầm thứ tự xử lý.",
              },
            ]
          : [],
    };
  });

  const existingLessonMap = new Map(data.lessons.map((l) => [l.lesson, l]));
  const flatLessons = course.units.flatMap((u) => u.lessons);
  const lessons = flatLessons.map((l, idx) => {
    const real = existingLessonMap.get(l.code);
    if (real && real.state !== "not_started") return real;
    if (idx === 0) {
      return {
        lesson: l.code,
        title: l.title,
        state: "completed" as const,
        watched_percent: l.has_video ? 96 : null,
      };
    }
    if (idx === 1) {
      return {
        lesson: l.code,
        title: l.title,
        state: "opened" as const,
        watched_percent: l.has_video ? 64 : null,
      };
    }
    return {
      lesson: l.code,
      title: l.title,
      state: "not_started" as const,
      watched_percent: null,
    };
  });

  return {
    ...data,
    activity: {
      ...data.activity,
      days_since_last_active: 0,
      active_days_7d: 4 + (seed % 2),
      active_days_30d: 12 + seed * 2,
      study_minutes_7d: 115 + seed * 20,
      practice_minutes_7d: 55 + seed * 10,
      video_minutes_7d: 60 + seed * 10,
      sessions: {
        total: 5,
        submitted: 4,
        abandoned: 1,
        timeout: 0,
        open: 0,
        abandon_rate: 0.2,
      },
    },
    behavior: {
      ...data.behavior,
      answers: 28 + seed * 4,
      rapid_guess_rate: 0.18,
      skip_rate: 0.06,
      answer_change_rate: 0.22,
      hint_rate: 0.16,
      median_answer_sec: 14.5 + seed * 2,
      practice_sessions: 5,
      focus_lost_per_session: 1.4,
      idle_per_session: 0.6,
      lesson_focus_lost: 3,
      lesson_idle: 1,
      time_of_day: {
        sang: 6 + seed,
        chieu: 8,
        toi: 14 + seed * 2,
        khuya: 2,
      },
    },
    skills,
    lessons,
    recent_sessions: [
      {
        date: "2026-11-30",
        mode: "practice",
        origin: "plan",
        end: "submitted",
        total: 10,
        answered: 10,
        correct: 8,
        active_min: 7.5,
      },
      {
        date: "2026-11-29",
        mode: "lesson_exercise",
        origin: "lesson",
        end: "submitted",
        total: 5,
        answered: 5,
        correct: 4,
        active_min: 4.2,
      },
      {
        date: "2026-11-27",
        mode: "practice",
        origin: "self",
        end: "abandoned",
        total: 10,
        answered: 4,
        correct: 2,
        active_min: 3.1,
      },
      {
        date: "2026-11-25",
        mode: "lesson_exercise",
        origin: "lesson",
        end: "submitted",
        total: 5,
        answered: 5,
        correct: 3,
        active_min: 5.0,
      },
    ],
    data_quality: { answers_total: 28 + seed * 4 },
  };
}
