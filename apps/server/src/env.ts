// Worker の実行環境（wrangler.jsonc の設定と Cloudflare のシークレット）
// Cloudflare 固有の型はモジュールとして読み込む（Web 側の型検査と衝突させないため）
import type {
  D1Database,
  ExecutionContext,
  Fetcher,
  Hyperdrive,
  KVNamespace,
} from "@cloudflare/workers-types/index.ts";
import type { Db } from "./db/client.ts";
import type { SessionUser } from "./auth/session.ts";

export interface Env {
  /** PostgreSQL への接続（本番は Hyperdrive 経由で Neon、ローカルは docker compose の DB） */
  HYPERDRIVE: Hyperdrive;
  /** 閲覧ログと、部室の Wi-Fi の接続元（Cloudflare D1）。未設定なら記録しない */
  VIEW_LOGS_DB?: D1Database;
  /** 施錠アナウンス設定のキャッシュなど（Cloudflare KV） */
  CACHE?: KVNamespace;
  /** Web アプリの静的ファイル */
  ASSETS?: Fetcher;

  // --- 設定値（wrangler.jsonc の vars） ---
  /** "development" のときだけ開発用ログインなどを有効にする */
  APP_ENV: "development" | "production";
  DISCORD_CLIENT_ID: string;
  DISCORD_GUILD_ID: string;
  /** 予約・鍵・開閉室の通知とアナウンスを送るチャンネル */
  ANNOUNCE_CHANNEL_ID?: string;
  /** 入退室の通知を送るチャンネル（未設定なら ANNOUNCE_CHANNEL_ID） */
  ENTRY_CHANNEL_ID?: string;
  /** ゲーム状況の通知を送るチャンネル（未設定なら入退室と同じチャンネル） */
  GAME_CHANNEL_ID?: string;
  /** ゲームごとの通知先のスレッド（「ゲーム名=スレッドID」のカンマ区切り）。ないゲームは GAME_CHANNEL_ID */
  GAME_THREAD_IDS?: string;
  /** "true" のときだけ、部室の Wi-Fi に接続中の部員が Web から入室できる */
  WIFI_ENTRY_ENABLED?: string;
  /** 上の対象にしないネットワークのグローバル IP アドレス（学内 Wi-Fi など。カンマ区切り） */
  WIFI_ENTRY_BLOCKED_IPS?: string;
  /** 報告がなくても常に部室の Wi-Fi とみなすグローバル IP アドレス（カンマ区切り） */
  WIFI_ENTRY_FIXED_IPS?: string;
  /** 予約通知で鍵の所持者をメンションする部室（既定: 3） */
  NOTIFY_ROOM_ID?: string;

  // --- シークレット（wrangler secret put / ローカルは .dev.vars） ---
  DISCORD_CLIENT_SECRET?: string;
  DISCORD_BOT_TOKEN?: string;
  DISCORD_PUBLIC_KEY?: string;
  /** 学生証リーダーの API キー（X-Api-Key ヘッダー） */
  READER_API_KEY?: string;
  /** admin にする Discord ユーザーID（カンマ区切り） */
  ADMIN_DISCORD_IDS?: string;
}

export interface Variables {
  db: Db;
  user: SessionUser;
}

export type AppEnv = { Bindings: Env; Variables: Variables };

export type { ExecutionContext };

export function isDevelopment(env: Env) {
  return env.APP_ENV === "development";
}

export function adminDiscordIds(env: Env) {
  return (env.ADMIN_DISCORD_IDS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}
