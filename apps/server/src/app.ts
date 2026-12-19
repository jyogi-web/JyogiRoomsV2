// アプリケーション全体のルーティング
//
//   /api/rooms/:id/touch  学生証リーダー（API キー認証）
//   /api/rooms/:id/network  部室の Wi-Fi の接続元の報告（API キー認証）
//   /api/admin/*          管理機能（admin / manager）
//   /api/games/*          ゲーム状況（ログインが必要）
//   /api/*                Web アプリ向け API（ログインが必要）
//   /auth/*               ログイン・ログアウト
//   /interactions         Discord Bot
//   それ以外              Web アプリ（静的ファイル。wrangler.jsonc の assets で配信）
//
// 注意: /api 配下のルートは登録順に評価される。ログイン不要のリーダー API と、
// 管理 API を先に登録すること（後ろの apiRoutes がすべての /api/* にログインを要求するため）。
import { Hono } from "hono";
import { csrf } from "hono/csrf";
import { secureHeaders } from "hono/secure-headers";
import { handleInteraction } from "./bot/interactions.ts";
import type { AppEnv } from "./env.ts";
import { errorHandler, withDb } from "./middleware.ts";
import { adminRoutes } from "./routes/admin.ts";
import { apiRoutes } from "./routes/api.ts";
import { authRoutes } from "./routes/auth.ts";
import { gameRoutes } from "./routes/games.ts";
import { readerRoutes } from "./routes/reader.ts";
import { networkReportRoutes, wifiRoutes } from "./routes/wifi.ts";

const app = new Hono<AppEnv>();

app.onError(errorHandler);
app.use(secureHeaders());

app.get("/health", (c) => c.text("OK"));
app.post("/interactions", (c) => handleInteraction(c.req.raw, c.env, c.executionCtx));

// Raspberry Pi からの報告。Origin を送らず、PostgreSQL も使わないため、csrf・withDb より前に登録する
app.route("/api", networkReportRoutes);

// 他サイトからのフォーム送信などによる不正な操作を防ぐ（Origin ヘッダーの検証）
app.use("/api/*", csrf());
app.use("/auth/*", csrf());
app.use("/api/*", withDb);
app.use("/auth/*", withDb);

const routes = app
  .route("/api", readerRoutes)
  .route("/api/admin", adminRoutes)
  .route("/api/games", gameRoutes)
  .route("/api", wifiRoutes)
  .route("/api", apiRoutes)
  .route("/auth", authRoutes);

app.notFound((c) => c.json({ error: "見つかりません" }, 404));

/** Web アプリが hc<AppType>() で API を型付きで呼び出すための型 */
export type AppType = typeof routes;
export default app;
