import { defineConfig } from "vite-plus";

export default defineConfig({
  test: {
    include: ["test/**/*.test.ts"],
    globalSetup: ["test/global-setup.ts"],
    // テストは1つのDBを共有するため、ファイルを並列に実行しない
    fileParallelism: false,
    // 開発者のPCと同じ条件で日時の扱いを検証するため、日本時間で実行する
    env: { TZ: "Asia/Tokyo" },
    testTimeout: 20_000,
  },
});
