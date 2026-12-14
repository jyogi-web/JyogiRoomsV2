// エラーのログ出力
//
// DB のエラーには、SQL のパラメーター（学生証の UID・学籍番号・氏名、Discord ID、トークンのハッシュなど）や
// 制約違反の詳細（"Key (card_uid)=(...)"）が含まれることがある。
// Cloudflare のログに個人情報を残さないよう、ログには原因の調査に必要な情報だけを出力する。

interface PgErrorLike {
  code?: string;
  constraint?: string;
  table?: string;
  column?: string;
  routine?: string;
  message?: string;
}

function describePgError(error: PgErrorLike) {
  return {
    code: error.code,
    constraint: error.constraint,
    table: error.table,
    column: error.column,
    routine: error.routine,
  };
}

/** ログに出力してよい形に変換する */
export function describeError(error: unknown): Record<string, unknown> {
  if (!(error instanceof Error)) return { error: typeof error };

  // Drizzle が DB のエラーを包んだもの（message にパラメーターが含まれるため使わない）
  if ("query" in error && "params" in error) {
    const cause = error.cause as PgErrorLike | undefined;
    return {
      name: "DrizzleQueryError",
      query: (error as { query: string }).query,
      cause: cause ? describePgError(cause) : undefined,
    };
  }
  // PostgreSQL のエラー（detail に値が含まれるため使わない）
  if ("code" in error && "severity" in error) {
    return { name: "DatabaseError", ...describePgError(error as PgErrorLike) };
  }
  return { name: error.name, message: error.message, stack: error.stack };
}

/** 個人情報を含めずにエラーを記録する */
export function logError(message: string, error: unknown) {
  console.error(message, JSON.stringify(describeError(error)));
}
