import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";

// 開発時は API（/api, /auth）を wrangler dev（apps/server, ポート 8787）へ転送する
// 本番では Worker が Web とAPI を同じドメインで配信するため、この設定は使われない
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // 5173（Vite の既定）は他のプロジェクトと衝突しやすいため変更している
    port: 5180,
    proxy: {
      "/api": "http://localhost:8787",
      "/auth": "http://localhost:8787",
    },
  },
  test: {
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
