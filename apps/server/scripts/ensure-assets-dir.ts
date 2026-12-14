// wrangler は assets の配信元ディレクトリ（apps/web/dist）が存在しないと起動できないため、
// Web アプリをまだビルドしていない場合に空のディレクトリを作っておく
import { mkdirSync } from "node:fs";
import { fileURLToPath } from "node:url";

mkdirSync(fileURLToPath(new URL("../../web/dist", import.meta.url)), { recursive: true });
