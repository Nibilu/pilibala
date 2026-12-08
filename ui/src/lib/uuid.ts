/** Browser UUIDs also work on plain-HTTP LAN and tailnet previews. */
export function createUuid(webCrypto: Crypto = globalThis.crypto): string {
  if (typeof webCrypto?.randomUUID === "function") return webCrypto.randomUUID();
  return createUuidFromRandomValues(webCrypto);
}

function createUuidFromRandomValues(webCrypto: Crypto): string {
  const bytes = new Uint8Array(16);
  if (typeof webCrypto?.getRandomValues === "function") webCrypto.getRandomValues(bytes);
  else for (let index = 0; index < bytes.length; index++) bytes[index] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, "0"));
  return [hex.slice(0, 4).join(""), hex.slice(4, 6).join(""), hex.slice(6, 8).join(""), hex.slice(8, 10).join(""), hex.slice(10).join("")].join("-");
}

/** Install the native API's LAN-safe fallback before UI components render. */
export function installRandomUUIDPolyfill(webCrypto: Crypto = globalThis.crypto): void {
  if (typeof webCrypto?.randomUUID === "function") return;
  Object.defineProperty(webCrypto, "randomUUID", {
    configurable: true,
    value: () => createUuidFromRandomValues(webCrypto),
  });
}
