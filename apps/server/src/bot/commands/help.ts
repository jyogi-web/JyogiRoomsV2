// /help コマンド
import { getBoolean } from "../options.ts";
import type { Command } from "../types.ts";
import { EPHEMERAL } from "../types.ts";

const DESCRIPTION = [
  "Webアプリ「JyogiRooms」の一部機能をDiscordから利用できるBotです。",
  "",
  "`*` = 入力必須",
  "`public` `False` で結果を自分だけに表示（`/call` `/help` 以外の全コマンド共通／デフォルト: 全員に表示）",
  "",
  "### 📅 部室予約",
  "`/list` — 今後の予約一覧を表示（最大10件）",
  "`/check` — 指定した日の予約を確認",
  "　　`preset` 今日 / 明日 から選択",
  "　　`date` 日付を直接指定（例: `11/23`, `2026/01/01`）",
  "`/reserve` — 予約を新規作成（※Webアプリへのログインが必要）",
  "　　*`date` 日付（例: `12/25`, `today`）",
  "　　*`start` 開始時刻（例: `10:00`, `10`）",
  "　　*`end` 終了時刻（例: `12:00`, `12`）",
  "　　`purpose` 利用目的（15文字以内）",
  "",
  "### 🚪 部室状況",
  "`/status` — 部室の状況を確認",
  "　　`room` 部室番号（省略時は全部室）",
  "",
  "### 🔑 鍵管理",
  "`/key` — 各部室の鍵持ち一覧を表示",
  "　　`room` 部室番号（省略時は全部室）",
  "`/call` — 指定した部室の鍵持ちをメンションして通知",
  "　　*`room` 部室番号（`1` / `2` / `3`）",
  "",
  "### 📊 統計・ランキング",
  "`/me` — 自分の部室利用統計を表示",
  "　　`room` 部室番号（省略時は全部室）",
  "`/rank` — 部室の訪問日数・滞在時間ランキングを表示",
  "　　`type` 訪問日数 / 滞在時間（デフォルト: 訪問日数）",
  "　　`period` 期間（今日 / 今週 / 今月 / 半年間 / 1年間 / 全期間）",
  "　　`room` 部室番号（省略時は全部室）",
  "",
  "### 🌐 Webアプリ",
  "予約の編集・削除、鍵の受け渡しなど、より詳細な操作はWebアプリをご利用ください",
  "https://rooms.jyogi.net",
  "",
  "### ❓ その他",
  "`/help` — このヘルプを表示",
  "　　`public` `True` で全員に表示（デフォルト: 自分のみ）",
].join("\n");

export const helpCommand: Command = {
  name: "help",
  async execute(ctx) {
    // /help だけは、既定で本人にのみ表示する
    const isPublic = getBoolean(ctx.interaction, "public") === true;
    return {
      embeds: [{ title: "📖 JyogiRooms Bot ヘルプ", description: DESCRIPTION, color: 0x0099ff }],
      ...(isPublic ? {} : { flags: EPHEMERAL }),
    };
  },
};
