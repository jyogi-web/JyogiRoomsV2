// Discord Interactions の型（使用する範囲のみ）
// https://discord.com/developers/docs/interactions/receiving-and-responding
import type { Db } from "../db/client.ts";
import type { Env } from "../env.ts";

export const InteractionType = {
  PING: 1,
  APPLICATION_COMMAND: 2,
  /** ボタンなどメッセージに付けた部品の操作 */
  MESSAGE_COMPONENT: 3,
  /** オプション入力中の候補の要求 */
  APPLICATION_COMMAND_AUTOCOMPLETE: 4,
} as const;
export const ResponseType = {
  PONG: 1,
  CHANNEL_MESSAGE: 4,
  DEFERRED_CHANNEL_MESSAGE: 5,
  /** ボタンが押されたメッセージを後から編集する */
  DEFERRED_UPDATE_MESSAGE: 6,
  /** ボタンが押されたメッセージを書き換える */
  UPDATE_MESSAGE: 7,
  AUTOCOMPLETE_RESULT: 8,
} as const;
/** USER の値は選ばれたユーザーの Discord ID（文字列） */
export const OptionType = { SUB_COMMAND: 1, STRING: 3, INTEGER: 4, BOOLEAN: 5, USER: 6 } as const;
export const ComponentType = { ACTION_ROW: 1, BUTTON: 2 } as const;
export const ButtonStyle = { PRIMARY: 1, SECONDARY: 2, SUCCESS: 3, DANGER: 4 } as const;
/** 実行した本人にだけ表示する */
export const EPHEMERAL = 64;

export interface InteractionOption {
  name: string;
  type: number;
  value?: string | number | boolean;
  /** サブコマンドの場合、そのオプション */
  options?: Array<InteractionOption>;
  /** オートコンプリートで入力中のオプション */
  focused?: boolean;
}

export interface Interaction {
  id: string;
  type: number;
  token: string;
  application_id: string;
  /** コマンドでは name と options、ボタンでは custom_id が入る */
  data?: { name?: string; options?: Array<InteractionOption>; custom_id?: string };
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

export interface Button {
  type: typeof ComponentType.BUTTON;
  style: number;
  label: string;
  /** 押されたときの処理を選ぶ識別子（「prefix:引数」の形、100文字以内） */
  custom_id: string;
}

export interface ActionRow {
  type: typeof ComponentType.ACTION_ROW;
  components: Array<Button>;
}

/** オートコンプリートの候補 */
export interface Choice {
  name: string;
  value: string | number;
}

/** コマンドの応答内容 */
export interface MessageData {
  content?: string;
  embeds?: Array<Embed>;
  /** 空配列にするとメッセージのボタンを消す */
  components?: Array<ActionRow>;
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
  /** `public` の指定がないときに本人にのみ表示する */
  privateByDefault?: boolean | ((interaction: Interaction) => boolean);
  execute(ctx: CommandContext): Promise<MessageData>;
  /** 入力中のオプションの候補（最大25件）。3秒以内に返せなければ Discord 側で候補なしになる */
  autocomplete?(ctx: CommandContext): Promise<Array<Choice>>;
}

/**
 * ボタンが押されたときの処理。custom_id が「prefix:引数」のものを受け持ち、
 * 返した内容でボタンのあるメッセージを書き換える（replyPrivately なら書き換えず、押した人にだけ返す）。
 * ボタンを押せるのは表示された人に限らない前提で、権限はここか domain で確認する。
 */
export interface ComponentHandler {
  prefix: string;
  replyPrivately?: boolean;
  execute(ctx: CommandContext, arg: string): Promise<MessageData>;
}
