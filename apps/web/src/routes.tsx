// 画面の URL と表示するページの対応
// 新しいページを追加したら、ここに登録する
import { createBrowserRouter } from "react-router";
import { Layout } from "./components/Layout.tsx";
import { RequireLogin } from "./lib/auth.tsx";
import { AdminAnnouncementPage } from "./pages/admin/AdminAnnouncementPage.tsx";
import { AdminAppUpdateFormPage } from "./pages/admin/AdminAppUpdateFormPage.tsx";
import { AdminAppUpdatesPage } from "./pages/admin/AdminAppUpdatesPage.tsx";
import { AdminCardsPage } from "./pages/admin/AdminCardsPage.tsx";
import { AdminKeyTransferLogsPage } from "./pages/admin/AdminKeyTransferLogsPage.tsx";
import { AdminLayout } from "./pages/admin/AdminLayout.tsx";
import { AdminRolePage } from "./pages/admin/AdminRolePage.tsx";
import { AdminSettingsPage } from "./pages/admin/AdminSettingsPage.tsx";
import { AdminUserPage } from "./pages/admin/AdminUserPage.tsx";
import { AdminUsersPage } from "./pages/admin/AdminUsersPage.tsx";
import { AdminViewLogsPage } from "./pages/admin/AdminViewLogsPage.tsx";
import { AppUpdatesPage } from "./pages/AppUpdatesPage.tsx";
import { CardPage } from "./pages/CardPage.tsx";
import { DashboardPage } from "./pages/DashboardPage.tsx";
import { GameHistoryPage } from "./pages/games/GameHistoryPage.tsx";
import { GamesPage } from "./pages/games/GamesPage.tsx";
import { KeyAssignPage } from "./pages/keys/KeyAssignPage.tsx";
import { KeysPage } from "./pages/keys/KeysPage.tsx";
import { KeyTransferPage } from "./pages/keys/KeyTransferPage.tsx";
import { LoginPage } from "./pages/LoginPage.tsx";
import { NotFoundPage } from "./pages/NotFoundPage.tsx";
import { VisitPlansPage } from "./pages/plans/VisitPlansPage.tsx";
import { ReservationDatePage } from "./pages/reservations/ReservationDatePage.tsx";
import { ReservationEditPage } from "./pages/reservations/ReservationEditPage.tsx";
import { ReservationNewPage } from "./pages/reservations/ReservationNewPage.tsx";
import { ReservationsPage } from "./pages/reservations/ReservationsPage.tsx";
import { RoomStatusPage } from "./pages/RoomStatusPage.tsx";
import { MyStatsPage } from "./pages/stats/MyStatsPage.tsx";
import { RankingPage } from "./pages/stats/RankingPage.tsx";
import { VisitLogsPage } from "./pages/VisitLogsPage.tsx";

export const router = createBrowserRouter([
  { path: "/login", element: <LoginPage /> },
  {
    element: (
      <RequireLogin>
        <Layout />
      </RequireLogin>
    ),
    children: [
      { path: "/", element: <DashboardPage /> },
      { path: "/rooms", element: <RoomStatusPage /> },
      { path: "/rooms/logs", element: <VisitLogsPage /> },
      { path: "/plans", element: <VisitPlansPage /> },
      { path: "/games", element: <GamesPage /> },
      { path: "/games/history", element: <GameHistoryPage /> },
      { path: "/reservations", element: <ReservationsPage /> },
      { path: "/reservations/new", element: <ReservationNewPage /> },
      { path: "/reservations/date/:date", element: <ReservationDatePage /> },
      { path: "/reservations/:id/edit", element: <ReservationEditPage /> },
      { path: "/keys", element: <KeysPage /> },
      { path: "/keys/:roomId/transfer", element: <KeyTransferPage /> },
      { path: "/keys/:roomId/assign", element: <KeyAssignPage /> },
      { path: "/card", element: <CardPage /> },
      { path: "/stats", element: <MyStatsPage /> },
      { path: "/stats/ranking", element: <RankingPage /> },
      { path: "/updates", element: <AppUpdatesPage /> },
      {
        path: "/admin",
        element: <AdminLayout />,
        children: [
          { index: true, element: <AdminUsersPage /> },
          { path: "roles/:role", element: <AdminRolePage /> },
          { path: "users/:id", element: <AdminUserPage /> },
          { path: "cards", element: <AdminCardsPage /> },
          { path: "key-transfer-logs", element: <AdminKeyTransferLogsPage /> },
          { path: "view-logs", element: <AdminViewLogsPage /> },
          { path: "settings", element: <AdminSettingsPage /> },
          { path: "announcement", element: <AdminAnnouncementPage /> },
          { path: "app-updates", element: <AdminAppUpdatesPage /> },
          { path: "app-updates/new", element: <AdminAppUpdateFormPage /> },
          { path: "app-updates/:id/edit", element: <AdminAppUpdateFormPage /> },
        ],
      },
      { path: "*", element: <NotFoundPage /> },
    ],
  },
]);
