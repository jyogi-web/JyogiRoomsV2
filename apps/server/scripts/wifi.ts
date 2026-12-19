// 部室の Raspberry Pi からの報告を再現する（この PC を部室の Wi-Fi に接続していることにする）
//   pnpm wifi <部室ID>
import { postToLocalServer, readDevVars } from "./_shared.ts";

const [roomId] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!roomId) {
  console.info("使い方: pnpm wifi <部室ID(1〜3)>");
  process.exit(1);
}

const vars = await readDevVars();
const response = await postToLocalServer(`/api/rooms/${roomId}/network`, {
  method: "POST",
  headers: { "X-Api-Key": vars.READER_API_KEY ?? "" },
});
console.info(`HTTP ${response.status}`);
console.info(JSON.stringify(await response.json(), null, 2));
