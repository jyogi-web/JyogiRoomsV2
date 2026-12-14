// Discord からのリクエストの署名検証（Ed25519）
// https://discord.com/developers/docs/interactions/overview#setting-up-an-endpoint-validating-security-request-headers

function hexToBytes(hex: string) {
  if (!/^(?:[0-9a-f]{2})+$/i.test(hex)) {
    return null;
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return bytes;
}

export async function verifySignature(args: {
  publicKey: string | undefined;
  signature: string | null;
  timestamp: string | null;
  body: string;
}): Promise<boolean> {
  if (!args.publicKey || !args.signature || !args.timestamp) {
    return false;
  }
  const key = hexToBytes(args.publicKey);
  const signature = hexToBytes(args.signature);
  if (!key || !signature) {
    return false;
  }
  try {
    const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "Ed25519" }, false, [
      "verify",
    ]);
    return await crypto.subtle.verify(
      "Ed25519",
      cryptoKey,
      signature,
      new TextEncoder().encode(args.timestamp + args.body),
    );
  } catch {
    return false;
  }
}
