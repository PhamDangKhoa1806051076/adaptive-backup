import { createBrowserRouter } from "react-router-dom";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { CourseLessons } from "./pages/CourseDetail";
import { CourseLayout, FirstCourseRedirect } from "./pages/CourseLayout";
import { CoursePractice } from "./pages/CoursePractice";
import { Courses } from "./pages/Courses";
import { Home } from "./pages/Home";
import { Learn, LessonRedirect } from "./pages/Learn";
import { Login } from "./pages/Login";
import { Mastery } from "./pages/Mastery";
import { MockTest } from "./pages/MockTest";
import { NotFound } from "./pages/NotFound";
import { Onboarding } from "./pages/Onboarding";
import { Progress } from "./pages/Progress";
import { PracticeSession } from "./pages/PracticeSession";
import { Register } from "./pages/Register";

export const router = createBrowserRouter([
  {
    path: "/login",
    element: <Login />,
  },
  {
    path: "/register",
    element: <Register />,
  },
  {
    element: <ProtectedRoute />,
    children: [
      {
        element: <AppLayout />,
        children: [
          {
            path: "/",
            element: <Home />,
          },
          {
            path: "/courses",
            element: <Courses />,
          },
          {
            path: "/bat-dau",
            element: <Onboarding />,
          },
          {
            path: "/courses/:subjectId",
            element: <CourseLayout />,
            children: [
              { index: true, element: <CourseLessons /> },
              { path: "luyen-tap", element: <CoursePractice /> },
              { path: "kiem-tra", element: <MockTest /> },
              { path: "nang-luc", element: <Mastery /> },
              { path: "tien-do", element: <Progress /> },
            ],
          },
          {
            path: "/lessons/:id",
            element: <LessonRedirect />,
          },
          {
            path: "/learn/:subjectId/:skillId/:step/:sessionId?",
            element: <Learn />,
          },
          {
            path: "/practice",
            element: <FirstCourseRedirect tab="luyen-tap" />,
          },
          {
            path: "/practice/sessions/:id",
            element: <PracticeSession />,
          },
          {
            path: "/tests",
            element: <FirstCourseRedirect tab="kiem-tra" />,
          },
          {
            path: "/mastery",
            element: <FirstCourseRedirect tab="nang-luc" />,
          },
        ],
      },
    ],
  },
  {
    path: "*",
    element: <NotFound />,
  },
]);
