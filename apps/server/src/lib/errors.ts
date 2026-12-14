/**
 * 利用者に表示してよい業務エラー。
 * message はそのまま画面や Discord に表示される前提で、日本語で書く。
 */
export class AppError extends Error {
  readonly status: 400 | 401 | 403 | 404 | 409 | 422 | 503;

  constructor(status: AppError["status"], message: string) {
    super(message);
    this.name = "AppError";
    this.status = status;
  }
}

export const badRequest = (message: string) => new AppError(400, message);
export const unauthorized = (message = "ログインが必要です") => new AppError(401, message);
export const forbidden = (message = "権限がありません") => new AppError(403, message);
export const notFound = (message: string) => new AppError(404, message);
/** 業務ルールに反する操作（旧システムと同じく 422 を返す） */
export const unprocessable = (message: string) => new AppError(422, message);

/** PostgreSQL のエラーコードを取り出す（制約違反の判定用） */
export function pgErrorCode(error: unknown): string | undefined {
  let current: unknown = error;
  // Drizzle はドライバのエラーを cause に包むことがある
  for (let i = 0; i < 3 && current; i++) {
    if (typeof current === "object" && current !== null && "code" in current) {
      const code = current.code;
      if (typeof code === "string" && /^[0-9A-Z]{5}$/.test(code)) {
        return code;
      }
    }
    current = (current as { cause?: unknown }).cause;
  }
  return undefined;
}

export const PG_UNIQUE_VIOLATION = "23505";
export const PG_EXCLUSION_VIOLATION = "23P01";
