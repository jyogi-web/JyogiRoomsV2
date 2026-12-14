// 学生証リーダーのタッチを再現する（実機がなくても入退室・学生証登録を確認できる）
//   pnpm touch <部室ID> <カードUID> [--student s24a001] [--name テスト] [--key リクエストID]
// 例: pnpm touch 1 DEV00000003      （サンプルデータの「部員 一郎」の学生証）
//     pnpm touch 2 NEWCARD01 --student s24a999 --name テスト   （未登録の学生証）
import { parseArgs } from "node:util";
import { postToLocalServer, readDevVars } from "./_shared.ts";

const { values, positionals } = parseArgs({
  // pnpm 経由で「--」付きで実行された場合も受け付ける
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  allowPositionals: true,
  options: { student: { type: "string" }, name: { type: "string" }, key: { type: "string" } },
});
const [roomId, cardUid] = positionals;
if (!roomId || !cardUid) {
  console.info(
    "使い方: pnpm touch <部室ID(1〜3)> <カードUID> [--student 学籍番号] [--name 氏名] [--key リクエストID]",
  );
  console.info("サンプルデータの学生証: DEV00000001（開発 太郎）〜 DEV00000006（部員 四郎）");
  process.exit(1);
}

const vars = await readDevVars();
const response = await postToLocalServer(`/api/rooms/${roomId}/touch`, {
  method: "POST",
  headers: {
    "Content-Type": "application/json",
    "X-Api-Key": vars.READER_API_KEY ?? "",
    ...(values.key ? { "Idempotency-Key": values.key } : {}),
  },
  body: JSON.stringify({
    card_uid: cardUid,
    student_id: values.student ?? "s99a000",
    student_name: values.name ?? "テスト　ユーザー",
  }),
});
console.info(`HTTP ${response.status}`);
console.info(JSON.stringify(await response.json(), null, 2));
