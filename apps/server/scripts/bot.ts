// Discord のスラッシュコマンドをローカルで再現する（Discord なしで Bot の動作を確認できる）
//   pnpm bot <コマンド名> [オプション名=値 ...] [--user <DiscordユーザーID>]
// 例: pnpm bot status
//     pnpm bot status room=1 public=false
//     pnpm bot reserve date=tomorrow start=13 end=15 purpose=勉強会
//     pnpm bot me --user 900000000000000001
// 署名は .dev.vars の開発用の鍵で行うため、本番と同じ署名検証の処理を通る。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { commandDefinitions } from "../src/bot/definitions.ts";
import { postToLocalServer, readDevVars } from "./_shared.ts";

const { values, positionals } = parseArgs({
  // pnpm 経由で「--」付きで実行された場合も受け付ける
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  allowPositionals: true,
  options: { user: { type: "string", default: "900000000000000003" } },
});
const [name, ...rawOptions] = positionals;
const definition = commandDefinitions.find((c) => c.name === name);
if (!definition) {
  console.info("使い方: pnpm bot <コマンド名> [オプション名=値 ...] [--user DiscordユーザーID]");
  console.info(`コマンド: ${commandDefinitions.map((c) => c.name).join(", ")}`);
  console.info("ユーザー: 900000000000000001（開発 太郎）〜 900000000000000007（新入 五郎）");
  process.exit(1);
}

const options = rawOptions.map((raw) => {
  const [key, ...rest] = raw.split("=");
  const value = rest.join("=");
  const optionDef = definition.options.find((o) => o.name === key);
  if (!optionDef) {
    console.error(
      `/${name} にオプション ${key} はありません（${definition.options.map((o) => o.name).join(", ")}）`,
    );
    process.exit(1);
  }
  const typed =
    optionDef.type === 5 ? value === "true" : optionDef.type === 4 ? Number(value) : value;
  return { name: key, type: optionDef.type, value: typed };
});

// Worker と同じサーバーID（wrangler.jsonc または .dev.vars の DISCORD_GUILD_ID）から実行したことにする
const vars = await readDevVars();
const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const guildId =
  vars.DISCORD_GUILD_ID ?? /"DISCORD_GUILD_ID":\s*"(\d*)"/.exec(wranglerConfig)?.[1] ?? "";

const body = JSON.stringify({
  id: "local",
  type: 2,
  token: "local-token",
  application_id: "local-app",
  data: { name, options },
  guild_id: guildId,
  member: { user: { id: values.user } },
});

const key = await crypto.subtle.importKey(
  "pkcs8",
  Buffer.from(vars.DEV_BOT_PRIVATE_KEY ?? "", "base64"),
  { name: "Ed25519" },
  false,
  ["sign"],
);
const timestamp = String(Math.floor(Date.now() / 1000));
const signature = Buffer.from(
  await crypto.subtle.sign("Ed25519", key, new TextEncoder().encode(timestamp + body)),
).toString("hex");

const response = await postToLocalServer("/interactions", {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Signature-Ed25519": signature,
    "X-Signature-Timestamp": timestamp,
  },
  body,
});
const result = (await response.json().catch(() => null)) as {
  type: number;
  data?: {
    content?: string;
    flags?: number;
    embeds?: Array<{ title?: string; description?: string }>;
  };
} | null;
if (!response.ok || !result) {
  console.error(`HTTP ${response.status}`);
  process.exit(1);
}
if (result.type === 5) {
  console.info(
    "（応答に時間がかかったため遅延応答になりました。内容は pnpm dev のターミナルに表示されます）",
  );
  process.exit(0);
}
const data = result.data ?? {};
if (data.flags === 64) {
  console.info("[本人にのみ表示]");
}
if (data.content) {
  console.info(data.content);
}
for (const embed of data.embeds ?? []) {
  console.info(`━━ ${embed.title ?? ""} ━━`);
  console.info(embed.description ?? "");
}
