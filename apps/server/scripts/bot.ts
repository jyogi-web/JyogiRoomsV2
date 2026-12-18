// Discord のスラッシュコマンドをローカルで再現する（Discord なしで Bot の動作を確認できる）
//   pnpm bot <コマンド名> [オプション名=値 ...] [--user <DiscordユーザーID>]
// 例: pnpm bot status
//     pnpm bot status room=1 public=false
//     pnpm bot reserve date=tomorrow start=13 end=15 purpose=勉強会
//     pnpm bot game now                              （サブコマンド）
//     pnpm bot me --user 900000000000000001
//     pnpm bot cancel --autocomplete reservation      （入力中の候補を表示する）
//     pnpm bot cancel reservation=12                  （確認のボタンの custom_id も表示される）
//     pnpm bot --component reservation-cancel:12      （ボタンを押したことにする）
// 署名は .dev.vars の開発用の鍵で行うため、本番と同じ署名検証の処理を通る。
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { commandDefinitions } from "../src/bot/definitions.ts";
import { postToLocalServer, readDevVars } from "./_shared.ts";

const { values, positionals } = parseArgs({
  // pnpm 経由で「--」付きで実行された場合も受け付ける
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  allowPositionals: true,
  options: {
    user: { type: "string", default: "900000000000000003" },
    autocomplete: { type: "string" },
    component: { type: "string" },
  },
});
const [name, ...args] = positionals;
const definition = commandDefinitions.find((c) => c.name === name);
if (!definition && !values.component) {
  console.info("使い方: pnpm bot <コマンド名> [オプション名=値 ...] [--user DiscordユーザーID]");
  console.info(
    "　　　  pnpm bot <コマンド名> --autocomplete <オプション名> [オプション名=入力中の値]",
  );
  console.info("　　　  pnpm bot --component <custom_id>");
  console.info(`コマンド: ${commandDefinitions.map((c) => c.name).join(", ")}`);
  console.info("ユーザー: 900000000000000001（開発 太郎）〜 900000000000000007（新入 五郎）");
  process.exit(1);
}

// /game now のようなサブコマンドがある場合は、2つ目の引数がサブコマンド名になる
const subcommands = (definition?.options ?? []).filter((o) => o.type === 1);
const subcommand = subcommands.find((o) => o.name === args[0]);
if (subcommands.length > 0 && !subcommand) {
  console.error(
    `/${name} のサブコマンドを指定してください（${subcommands.map((o) => o.name).join(", ")}）`,
  );
  process.exit(1);
}
const rawOptions = subcommand ? args.slice(1) : args;
const definitionOptions = (subcommand ?? definition)?.options ?? [];
const options: Array<{ name: string; type: number; value: unknown; focused?: boolean }> =
  rawOptions.map((raw) => {
    const [key, ...rest] = raw.split("=");
    const value = rest.join("=");
    const optionDef = definitionOptions.find((o) => o.name === key);
    if (!optionDef) {
      console.error(
        `/${name} にオプション ${key} はありません（${definitionOptions.map((o) => o.name).join(", ")}）`,
      );
      process.exit(1);
    }
    // 候補の要求では、入力中の値はそのまま文字列で送られる
    if (key === values.autocomplete) {
      return { name: key, type: optionDef.type, value, focused: true };
    }
    const typed =
      optionDef.type === 5 ? value === "true" : optionDef.type === 4 ? Number(value) : value;
    return { name: key, type: optionDef.type, value: typed };
  });
if (values.autocomplete && !options.some((o) => o.focused)) {
  const optionDef = definitionOptions.find((o) => o.name === values.autocomplete);
  if (!optionDef) {
    console.error(`/${name} にオプション ${values.autocomplete} はありません`);
    process.exit(1);
  }
  options.push({ name: optionDef.name, type: optionDef.type, value: "", focused: true });
}

// Worker と同じサーバーID（wrangler.jsonc または .dev.vars の DISCORD_GUILD_ID）から実行したことにする
const vars = await readDevVars();
const wranglerConfig = readFileSync(new URL("../wrangler.jsonc", import.meta.url), "utf8");
const guildId =
  vars.DISCORD_GUILD_ID ?? /"DISCORD_GUILD_ID":\s*"(\d*)"/.exec(wranglerConfig)?.[1] ?? "";

// 2: コマンド、3: ボタン、4: 候補の要求
const body = JSON.stringify({
  id: "local",
  type: values.component ? 3 : values.autocomplete ? 4 : 2,
  token: "local-token",
  application_id: "local-app",
  data: values.component
    ? { custom_id: values.component, component_type: 2 }
    : { name, options: subcommand ? [{ name: subcommand.name, type: 1, options }] : options },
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
    components?: Array<{ components: Array<{ label: string; custom_id: string }> }>;
    choices?: Array<{ name: string; value: string | number }>;
  };
} | null;
if (!response.ok || !result) {
  console.error(`HTTP ${response.status}`);
  process.exit(1);
}
if (result.type === 8) {
  const choices = result.data?.choices ?? [];
  console.info(choices.length === 0 ? "（候補なし）" : "候補（表示名 → 値）:");
  for (const choice of choices) {
    console.info(`  ${choice.name} → ${choice.value}`);
  }
  process.exit(0);
}
if (result.type === 5 || result.type === 6) {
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
if (result.type === 7) {
  console.info("[ボタンのあったメッセージを書き換え]");
}
for (const embed of data.embeds ?? []) {
  console.info(`━━ ${embed.title ?? ""} ━━`);
  console.info(embed.description ?? "");
}
for (const button of (data.components ?? []).flatMap((row) => row.components)) {
  console.info(`[ボタン] ${button.label}  →  pnpm bot --component ${button.custom_id}`);
}
