import { createBrowserRouter } from "react-router-dom";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LessonPage } from "./pages/LessonPage";
import { LibraryPage } from "./pages/LibraryPage";
import { LoginPage } from "./pages/LoginPage";
import { NotFoundPage } from "./pages/NotFoundPage";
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
    path: "/hanh-vi",
    title: "Hành vi học tập",
    description: "Thời gian học, nhịp học và thói quen làm bài sẽ hiện ở đây khi có dữ liệu.",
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
