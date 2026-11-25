import { createBrowserRouter } from "react-router-dom";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { BehaviorPage } from "./pages/BehaviorPage";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LessonPage } from "./pages/LessonPage";
import { LibraryPage } from "./pages/LibraryPage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { PracticePage } from "./pages/PracticePage";
import { PracticeSessionPage } from "./pages/PracticeSessionPage";
import { RegisterPage } from "./pages/RegisterPage";

const SOON = [
  {
    path: "/lo-trinh",
    title: "Lộ trình học",
    description: "Lộ trình cá nhân sẽ được đề xuất sau khi hệ thống thu thập đủ dữ liệu học của bạn.",
  },
  {
    path: "/nang-luc",
    title: "Năng lực",
    description: "Đánh giá năng lực theo từng kỹ năng sẽ có khi bạn bắt đầu luyện tập.",
  },
  {
    path: "/nhom",
    title: "Nhóm học tập",
    description: "Chưa có nhóm học tập.",
  },
  {
    path: "/cai-dat",
    title: "Cài đặt",
    description: "Chưa có mục cài đặt nào.",
  },
];

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  { path: "/register", element: <RegisterPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <DashboardPage /> },
          { path: "/thu-vien", element: <LibraryPage /> },
          { path: "/bai-hoc/:id", element: <LessonPage /> },
          { path: "/luyen-tap", element: <PracticePage /> },
          { path: "/luyen-tap/:sessionId", element: <PracticeSessionPage /> },
          { path: "/hanh-vi", element: <BehaviorPage /> },
          ...SOON.map(({ path, title, description }) => ({
            path,
            element: <ComingSoonPage title={title} description={description} />,
          })),
        ],
      },
    ],
  },
  { path: "*", element: <NotFoundPage /> },
]);
