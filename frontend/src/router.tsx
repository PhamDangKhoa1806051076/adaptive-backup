import { createBrowserRouter } from "react-router-dom";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { AdmissionsPage } from "./pages/AdmissionsPage";
import { AdvisingPage } from "./pages/AdvisingPage";
import { BehaviorPage } from "./pages/BehaviorPage";
import { ComingSoonPage } from "./pages/ComingSoonPage";
import { DashboardPage } from "./pages/DashboardPage";
import { LearningPathPage } from "./pages/LearningPathPage";
import { LessonPage } from "./pages/LessonPage";
import { LibraryPage } from "./pages/LibraryPage";
import { LoginPage } from "./pages/LoginPage";
import { MasteryPage } from "./pages/MasteryPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { OrientationPage } from "./pages/OrientationPage";
import { PracticePage } from "./pages/PracticePage";
import { PracticeSessionPage } from "./pages/PracticeSessionPage";
import { RegisterPage } from "./pages/RegisterPage";
import { SupportStaffPage } from "./pages/SupportStaffPage";

const SOON = [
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
  // Tư vấn tuyển sinh công khai: không cần đăng nhập
  { path: "/tuyen-sinh", element: <AdmissionsPage /> },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          { path: "/", element: <DashboardPage /> },
          { path: "/dinh-huong", element: <OrientationPage /> },
          { path: "/thu-vien", element: <LibraryPage /> },
          { path: "/bai-hoc/:id", element: <LessonPage /> },
          { path: "/luyen-tap", element: <PracticePage /> },
          { path: "/luyen-tap/:sessionId", element: <PracticeSessionPage /> },
          { path: "/hanh-vi", element: <BehaviorPage /> },
          { path: "/nang-luc", element: <MasteryPage /> },
          { path: "/lo-trinh", element: <LearningPathPage /> },
          { path: "/tu-van", element: <AdvisingPage /> },
          { path: "/ho-tro", element: <SupportStaffPage /> },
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
