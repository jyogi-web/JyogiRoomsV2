// スラッシュコマンドの定義（Discord に登録する内容）
// 変更したら `pnpm bot:register` で Discord に登録する（本番は main への Push 時に CI が登録する）
// https://discord.com/developers/docs/interactions/application-commands
import { RECRUIT_MAX } from "../domain/games.ts";
import { OptionType } from "./types.ts";

const PUBLIC_OPTION = {
  name: "public",
  description: "チャンネル全体に表示する（falseにすると自分だけに表示）",
  type: OptionType.BOOLEAN,
  required: false,
};

/** 入力中に今後の予約が候補として表示される（値は予約 ID） */
const RESERVATION_OPTION = {
  name: "reservation",
  description: "対象の予約（候補から選択）",
  type: OptionType.INTEGER,
  required: true,
  autocomplete: true,
};

const ROOM_CHOICES = [
  { name: "1", value: "1" },
  { name: "2", value: "2" },
  { name: "3", value: "3" },
];

const GAME_OPTION = {
  name: "game",
  description: "遊ぶゲーム（候補から選択。ない場合はWebアプリで追加）",
  type: OptionType.INTEGER,
  required: true,
  autocomplete: true,
};

const GAME_MEMO_OPTION = {
  name: "memo",
  description: "ひとことメモ（例: 星墓プレイ中、白犬隊）",
  type: OptionType.STRING,
  required: false,
  max_length: 50,
};

interface OptionDefinition {
  name: string;
  description: string;
  type: number;
  required?: boolean;
  /** 入力できる文字数（STRING のみ） */
  max_length?: number;
  autocomplete?: boolean;
  choices?: Array<{ name: string; value: string | number }>;
  /** サブコマンドのオプション */
  options?: Array<OptionDefinition>;
}

interface CommandDefinition {
  name: string;
  description: string;
  options?: Array<OptionDefinition>;
}

export const commandDefinitions: Array<CommandDefinition> = [
  {
    name: "list",
    description: "今後の予約一覧を表示します",
    options: [PUBLIC_OPTION],
  },
  {
    name: "check",
    description: "指定した日の予約を確認します",
    options: [
      {
        name: "preset",
        description: "日付プリセット",
        type: OptionType.STRING,
        required: false,
        choices: [
          { name: "今日 (Today)", value: "today" },
          { name: "明日 (Tomorrow)", value: "tomorrow" },
        ],
      },
      {
        name: "date",
        description: "日付指定 (例: 11/23, 2025/01/01)",
        type: OptionType.STRING,
        required: false,
      },
      PUBLIC_OPTION,
    ],
  },
  {
    name: "reserve",
    description: "予約を新規作成します",
    options: [
      {
        name: "date",
        description: "日付 (例: 12/25, 2026/01/01, today)",
        type: OptionType.STRING,
        required: true,
      },
      {
        name: "start",
        description: "開始時刻 (例: 13:00, 13)",
        type: OptionType.STRING,
        required: true,
      },
      {
        name: "end",
        description: "終了時刻 (例: 14:00, 14)",
        type: OptionType.STRING,
        required: true,
      },
      { name: "purpose", description: "利用目的 (任意)", type: OptionType.STRING, required: false },
      PUBLIC_OPTION,
    ],
  },
  {
    name: "cancel",
    description: "自分の予約を取り消します（確認のボタンが表示されます）",
    options: [RESERVATION_OPTION],
  },
  {
    name: "edit",
    description: "自分の予約を変更します（指定しなかった項目はそのまま）",
    options: [
      RESERVATION_OPTION,
      {
        name: "date",
        description: "日付 (例: 12/25, 2026/01/01, today)",
        type: OptionType.STRING,
        required: false,
      },
      {
        name: "start",
        description: "開始時刻 (例: 13:00, 13)",
        type: OptionType.STRING,
        required: false,
      },
      {
        name: "end",
        description: "終了時刻 (例: 14:00, 14)",
        type: OptionType.STRING,
        required: false,
      },
      { name: "purpose", description: "利用目的", type: OptionType.STRING, required: false },
    ],
  },
  {
    name: "key",
    description: "各部室の鍵持ち一覧を表示します",
    options: [
      {
        name: "room",
        description: "部室番号（省略時は全部室を表示）",
        type: OptionType.STRING,
        required: false,
        choices: ROOM_CHOICES,
      },
      PUBLIC_OPTION,
    ],
  },
  {
    name: "give",
    description: "自分の鍵を他の部員に渡します（確認のボタンが表示されます）",
    options: [
      { name: "to", description: "鍵を渡す相手", type: OptionType.USER, required: true },
      {
        name: "room",
        description: "部室番号（持っている鍵が1つなら省略できます）",
        type: OptionType.STRING,
        required: false,
        choices: ROOM_CHOICES,
      },
    ],
  },
  {
    name: "call",
    description: "指定した部室の鍵持ちをメンションして通知します",
    options: [
      {
        name: "room",
        description: "部室番号（例: 1, 2, 3）",
        type: OptionType.STRING,
        required: true,
        choices: ROOM_CHOICES,
      },
    ],
  },
  {
    name: "help",
    description: "コマンドの使い方を表示します",
    options: [
      {
        name: "public",
        description: "チャンネル全体に表示する（デフォルトは自分だけ）",
        type: OptionType.BOOLEAN,
        required: false,
      },
    ],
  },
  {
    name: "status",
    description: "部室の状況を確認します",
    options: [
      {
        name: "room",
        description: "部室番号（省略時は全部室を表示）",
        type: OptionType.STRING,
        required: false,
        choices: ROOM_CHOICES,
      },
      PUBLIC_OPTION,
    ],
  },
  {
    name: "exit",
    description: "入室中の部室から退室します（学生証のタッチし忘れに）",
  },
  {
    name: "game",
    description: "第２部室のゲーム状況を確認・操作します",
    options: [
      {
        name: "now",
        description: "プレイ中のゲームと参加者を表示します（参加もできます）",
        type: OptionType.SUB_COMMAND,
        options: [PUBLIC_OPTION],
      },
      {
        name: "start",
        description: "ゲームを始めます（第２部室に入室中の人のみ）",
        type: OptionType.SUB_COMMAND,
        options: [GAME_OPTION, GAME_MEMO_OPTION],
      },
      {
        name: "bosyu",
        description: "一緒に遊ぶ人を募集します（第２部室に入室中の人のみ）",
        type: OptionType.SUB_COMMAND,
        options: [
          GAME_OPTION,
          {
            name: "ninzu",
            description: "あと何人募集するか",
            type: OptionType.INTEGER,
            required: true,
            choices: Array.from({ length: RECRUIT_MAX }, (_, i) => ({
              name: `@${i + 1}募集`,
              value: i + 1,
            })),
          },
          GAME_MEMO_OPTION,
        ],
      },
      {
        name: "leave",
        description: "参加中のゲームから抜けます",
        type: OptionType.SUB_COMMAND,
      },
      {
        name: "end",
        description: "参加中のゲームを終了します",
        type: OptionType.SUB_COMMAND,
      },
    ],
  },
  {
    name: "rank",
    description: "部室の訪問回数・滞在時間ランキングを表示します",
    options: [
      {
        name: "type",
        description: "ランキングの種類",
        type: OptionType.STRING,
        required: false,
        choices: [
          { name: "訪問日数", value: "visits" },
          { name: "滞在時間", value: "duration" },
        ],
      },
      {
        name: "period",
        description: "期間",
        type: OptionType.STRING,
        required: false,
        choices: [
          { name: "今日", value: "today" },
          { name: "今週", value: "week" },
          { name: "今月", value: "month" },
          { name: "半年間", value: "half_year" },
          { name: "1年間", value: "year" },
          { name: "全期間", value: "all" },
        ],
      },
      {
        name: "room",
        description: "部室番号（省略時は全部室を表示）",
        type: OptionType.STRING,
        required: false,
        choices: ROOM_CHOICES,
      },
      PUBLIC_OPTION,
    ],
  },
  {
    name: "me",
    description: "自分の部室利用統計を表示します",
    options: [
      {
        name: "room",
        description: "部室番号（省略時は全部室を表示）",
        type: OptionType.INTEGER,
        required: false,
        choices: [
          { name: "1", value: 1 },
          { name: "2", value: 2 },
          { name: "3", value: 3 },
        ],
      },
      PUBLIC_OPTION,
    ],
  },
];
