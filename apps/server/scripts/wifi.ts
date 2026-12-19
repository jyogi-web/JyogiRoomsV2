// 部室の Raspberry Pi による Wi-Fi の接続確認を再現する（実機がなくても Web からの入室を確認できる）
//   pnpm wifi <部室ID> <MACアドレス...>
import { postToLocalServer, readDevVars } from "./_shared.ts";

const [roomId, ...macAddresses] = process.argv.slice(2).filter((arg) => arg !== "--");
if (!roomId || macAddresses.length === 0) {
  console.info("使い方: pnpm wifi <部室ID(1〜3)> <MACアドレス...>");
  process.exit(1);
}

const vars = await readDevVars();
const response = await postToLocalServer(`/api/rooms/${roomId}/devices`, {
  method: "POST",
  headers: { "Content-Type": "application/json", "X-Api-Key": vars.READER_API_KEY ?? "" },
  body: JSON.stringify({ mac_addresses: macAddresses }),
});
console.info(`HTTP ${response.status}`);
console.info(JSON.stringify(await response.json(), null, 2));
