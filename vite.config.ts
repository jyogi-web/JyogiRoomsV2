import { defineConfig } from "vite-plus";

// リポジトリ全体の lint / format 設定（`vp check` が参照する）
// パッケージ固有の設定が必要な場合は overrides を使う
//
// lint は「不具合につながりやすい書き方」を検出する規則に絞っている。
// 好みのスタイルを強制する規則は、開発者の負担に見合わないため有効にしていない。
export default defineConfig({
  fmt: {
    // ドキュメントは手動の改行を意図的に使っているため整形しない。生成ファイルも対象外
    ignorePatterns: ["**/*.md", "**/drizzle/meta/**"],
  },
  lint: {
    plugins: ["typescript", "unicorn", "oxc", "import", "react"],
    categories: { correctness: "error" },
    ignorePatterns: ["**/node_modules/**", "**/dist/**", "**/drizzle/meta/**"],
    options: { typeAware: true, typeCheck: true },
    jsPlugins: [{ name: "vite-plus", specifier: "vite-plus/oxlint-plugin" }],
    rules: {
      eqeqeq: "error",
      "no-console": ["error", { allow: ["warn", "error", "info"] }],
      "typescript/consistent-type-imports": "error",
      // await し忘れた Promise（処理の完了を待たずに進んでしまう不具合）を検出する
      "typescript/no-floating-promises": "error",
      "typescript/no-misused-promises": "error",
      "react/rules-of-hooks": "error",
      "vite-plus/prefer-vite-plus-imports": "error",
    },
    overrides: [
      {
        // 開発用スクリプトは標準出力に結果を表示する
        files: ["apps/server/scripts/**"],
        rules: { "no-console": "off" },
      },
    ],
  },
  run: {
    cache: true,
  },
});
