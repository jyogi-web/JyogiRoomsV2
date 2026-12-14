import { describe, expect, test } from "vite-plus/test";
import { schema } from "../src/db/client.ts";
import { describeError } from "../src/lib/log.ts";
import { createUser, setupTestDb } from "./helpers.ts";

const db = setupTestDb();

describe("エラーのログ出力", () => {
  test("DB のエラーをログに出しても、SQL のパラメーターや制約違反の値（個人情報）は含まれない", async () => {
    await createUser(db, { cardUid: "SECRET-CARD-UID" });
    const b = await createUser(db);
    const error = await db
      .insert(schema.nfcCards)
      .values({
        userId: b.id,
        cardUid: "SECRET-CARD-UID",
        studentId: "s99z999",
        studentName: "ヒミツ",
      })
      .then(
        () => null,
        (e: unknown) => e,
      );
    expect(error).not.toBeNull();
    const logged = JSON.stringify(describeError(error));
    expect(logged).toContain("23505");
    expect(logged).toContain("index_nfc_cards_on_card_uid");
    for (const secret of ["SECRET-CARD-UID", "s99z999", "ヒミツ"]) {
      expect(logged).not.toContain(secret);
    }
  });
});
