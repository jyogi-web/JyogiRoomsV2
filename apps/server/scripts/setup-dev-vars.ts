// ローカル開発用の .dev.vars を作成する（すでにあれば何もしない）
// Discord Bot の動作確認（pnpm bot）用に、開発専用の署名鍵をその場で生成する。
// この鍵は各自の PC にだけ存在し、本番の Discord アプリケーションとは無関係。
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const target = fileURLToPath(new URL("../.dev.vars", import.meta.url));
const example = fileURLToPath(new URL("../.dev.vars.example", import.meta.url));

if (existsSync(target)) {
  console.info(".dev.vars はすでにあります（作り直す場合は削除してから再実行してください）。");
  process.exit(0);
}

const keyPair = await crypto.subtle.generateKey({ name: "Ed25519" }, true, ["sign", "verify"]);
const toHex = (buffer: ArrayBuffer) => Buffer.from(buffer).toString("hex");
const publicKey = toHex(await crypto.subtle.exportKey("raw", keyPair.publicKey));
const privateKey = Buffer.from(await crypto.subtle.exportKey("pkcs8", keyPair.privateKey)).toString(
  "base64",
);

const content = readFileSync(example, "utf8")
  .replace(/^DISCORD_PUBLIC_KEY=.*$/m, `DISCORD_PUBLIC_KEY=${publicKey}`)
  .replace(/^DEV_BOT_PRIVATE_KEY=.*$/m, `DEV_BOT_PRIVATE_KEY=${privateKey}`);
writeFileSync(target, content);
console.info(".dev.vars を作成しました。");
