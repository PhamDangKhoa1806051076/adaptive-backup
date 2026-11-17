import { useMutation, useQueryClient } from "@tanstack/react-query";
import { useNavigate } from "react-router-dom";
import { startSession } from "../api/practice";
import { queryKeys } from "../api/queryKeys";
import type { PracticeSessionStartOut } from "../api/types";
import { UNIT_TEST_SIZE } from "./course";

/** Bắt đầu kiểm tra chương rồi chuyển sang trang làm bài. */
export function useStartUnitTest(subjectId: number) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  return useMutation<PracticeSessionStartOut, unknown, number>({
    mutationFn: (unitId) =>
      startSession({
        subject_id: subjectId,
        mode: "unit_test",
        unit_id: unitId,
        size: UNIT_TEST_SIZE,
      }),
    onSuccess: (res) => {
      void queryClient.invalidateQueries({
        queryKey: queryKeys.practiceSessionsRoot,
      });
      navigate(`/practice/sessions/${res.session.id}`);
    },
  });
}

