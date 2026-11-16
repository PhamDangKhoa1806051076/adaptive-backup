import { createBrowserRouter } from "react-router-dom";
import { ProtectedRoute } from "./auth/ProtectedRoute";
import { AppLayout } from "./layouts/AppLayout";
import { Courses } from "./pages/Courses";
import { Home } from "./pages/Home";
import { LessonDetail } from "./pages/LessonDetail";
import { Login } from "./pages/Login";
import { Mastery } from "./pages/Mastery";
import { NotFound } from "./pages/NotFound";
import { PracticeSession } from "./pages/PracticeSession";
import { PracticeSetup } from "./pages/PracticeSetup";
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
            path: "/lessons/:id",
            element: <LessonDetail />,
          },
          {
            path: "/practice",
            element: <PracticeSetup />,
          },
          {
            path: "/practice/sessions/:id",
            element: <PracticeSession />,
          },
          {
            path: "/mastery",
            element: <Mastery />,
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
