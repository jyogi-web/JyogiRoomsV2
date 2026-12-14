// 開発用スクリプトの共通処理
import { LOCAL_DATABASE_URL } from "../src/db/client.ts";

export function databaseUrl() {
  return process.env.DATABASE_URL ?? LOCAL_DATABASE_URL;
}

/** 接続先がローカルのDBかどうか */
export function isLocalDatabase(url: string) {
  const host = new URL(url).hostname;
  return ["localhost", "127.0.0.1", "::1", "db"].includes(host);
}

/** ローカル以外のDBに対する実行を拒否する（本番データの誤操作防止） */
export function assertLocalDatabase(url: string, scriptName: string) {
  if (!isLocalDatabase(url)) {
    console.error(`${scriptName} はローカルDB専用です。接続先: ${new URL(url).hostname}`);
    process.exit(1);
  }
}

/** .dev.vars を読み込む（開発用スクリプト用） */
export async function readDevVars(): Promise<Record<string, string>> {
  const { readFileSync, existsSync } = await import("node:fs");
  const path = new URL("../.dev.vars", import.meta.url);
  if (!existsSync(path)) {
    console.error(".dev.vars がありません。先に pnpm dev:setup を実行してください。");
    process.exit(1);
  }
  const vars: Record<string, string> = {};
  for (const line of readFileSync(path, "utf8").split(/\r?\n/)) {
    const m = /^([A-Z0-9_]+)=(.*)$/.exec(line.trim());
    if (m) {
      vars[m[1]] = m[2]!;
    }
  }
  return vars;
}

/** ローカルで起動中のサーバー（pnpm dev） */
export const LOCAL_SERVER_URL = process.env.SERVER_URL ?? "http://localhost:8787";

export async function postToLocalServer(path: string, init: RequestInit) {
  try {
    return await fetch(`${LOCAL_SERVER_URL}${path}`, init);
  } catch {
    console.error(
      `サーバーに接続できません（${LOCAL_SERVER_URL}）。別のターミナルで pnpm dev を実行してください。`,
    );
    process.exit(1);
  }
}
