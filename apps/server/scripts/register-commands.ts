// スラッシュコマンドの定義を Discord に登録する（本番の Bot トークンが必要。通常は CI が実行する）
//   DISCORD_BOT_TOKEN=... DISCORD_CLIENT_ID=... pnpm bot:register
import { commandDefinitions } from "../src/bot/definitions.ts";

const token = process.env.DISCORD_BOT_TOKEN;
const clientId = process.env.DISCORD_CLIENT_ID;
if (!token || !clientId) {
  console.error("DISCORD_BOT_TOKEN と DISCORD_CLIENT_ID を環境変数で指定してください。");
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
