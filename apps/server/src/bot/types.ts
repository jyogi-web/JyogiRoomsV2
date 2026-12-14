// Discord Interactions の型（使用する範囲のみ）
// https://discord.com/developers/docs/interactions/receiving-and-responding
import type { Db } from "../db/client.ts";
import type { Env } from "../env.ts";

export const InteractionType = { PING: 1, APPLICATION_COMMAND: 2 } as const;
export const ResponseType = { PONG: 1, CHANNEL_MESSAGE: 4, DEFERRED_CHANNEL_MESSAGE: 5 } as const;
export const OptionType = { STRING: 3, INTEGER: 4, BOOLEAN: 5 } as const;
/** 実行した本人にだけ表示する */
export const EPHEMERAL = 64;

export interface InteractionOption {
  name: string;
  type: number;
  value?: string | number | boolean;
}

export interface Interaction {
  id: string;
  type: number;
  token: string;
  application_id: string;
  data?: { name: string; options?: Array<InteractionOption> };
  /** コマンドを実行したサーバー（DM の場合はない） */
  guild_id?: string;
  member?: { user: { id: string } };
  user?: { id: string };
}

export interface Embed {
  title?: string;
  description?: string;
  color?: number;
  timestamp?: string;
}

/** コマンドの応答内容 */
export interface MessageData {
  content?: string;
  embeds?: Array<Embed>;
  flags?: number;
  allowed_mentions?: { parse?: Array<"users" | "roles" | "everyone"> };
}

export interface CommandContext {
  interaction: Interaction;
  env: Env;
  now: Date;
  /** 実行した Discord ユーザーの ID */
  discordUserId: string | null;
  /** DB 接続（必要になったときに開く） */
  db(): Promise<Db>;
  /** 応答後に続けて行う処理（閲覧ログの記録など） */
  waitUntil(promise: Promise<unknown>): void;
}

export interface Command {
  name: string;
  execute(ctx: CommandContext): Promise<MessageData>;
}
