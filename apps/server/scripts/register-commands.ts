// スラッシュコマンドの定義を Discord に登録する（本番の Bot トークンが必要。通常は CI が実行する）
//   DISCORD_BOT_TOKEN=... pnpm bot:register
// アプリケーション ID は wrangler.jsonc の DISCORD_CLIENT_ID を使う（環境変数 DISCORD_CLIENT_ID で上書きできる）
import { readFileSync } from "node:fs";
import { commandDefinitions } from "../src/bot/definitions.ts";

const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const token = process.env.DISCORD_BOT_TOKEN;
const clientId =
  process.env.DISCORD_CLIENT_ID || /"DISCORD_CLIENT_ID":\s*"(\d+)"/.exec(wranglerConfig)?.[1];
if (!token || !clientId) {
  console.error(
    "環境変数 DISCORD_BOT_TOKEN と、wrangler.jsonc の DISCORD_CLIENT_ID を設定してください。",
  );
  process.exit(1);
}

const response = await fetch(`https://discord.com/api/v10/applications/${clientId}/commands`, {
  method: "PUT",
  headers: { Authorization: `Bot ${token}`, "Content-Type": "application/json" },
  body: JSON.stringify(commandDefinitions),
});
if (!response.ok) {
  console.error(`登録に失敗しました: HTTP ${response.status} ${await response.text()}`);
  process.exit(1);
}
console.info(`${commandDefinitions.length} 個のコマンドを登録しました。`);
