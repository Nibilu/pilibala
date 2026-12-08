import { describe, expect, it, vi } from "vitest";
import { createUuid, installRandomUUIDPolyfill } from "./uuid";

describe("createUuid", () => {
  it("creates a v4 UUID from getRandomValues when randomUUID is unavailable", () => {
    const fakeCrypto = {
      getRandomValues<T extends ArrayBufferView | null>(array: T): T {
        if (array instanceof Uint8Array) array.set(new Uint8Array(16).fill(1));
        return array;
      },
    } as unknown as Crypto;

    const uuid = createUuid(fakeCrypto);
    expect(uuid).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });
});

describe("installRandomUUIDPolyfill", () => {
  it("adds randomUUID using getRandomValues when the browser lacks the native method", () => {
    const fakeCrypto = {
      getRandomValues<T extends ArrayBufferView | null>(array: T): T {
        if (array instanceof Uint8Array) array.set(new Uint8Array(16).fill(7));
        return array;
      },
    } as unknown as Crypto;

    installRandomUUIDPolyfill(fakeCrypto);
    expect(typeof fakeCrypto.randomUUID).toBe("function");
    expect(fakeCrypto.randomUUID?.()).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("does not replace a native randomUUID implementation", () => {
    const native = vi.fn(() => "native-uuid");
    const fakeCrypto = {
      randomUUID: native,
      getRandomValues: vi.fn(),
    } as unknown as Crypto;

    installRandomUUIDPolyfill(fakeCrypto);
    expect(fakeCrypto.randomUUID).toBe(native);
    expect(fakeCrypto.randomUUID?.()).toBe("native-uuid");
    expect(fakeCrypto.getRandomValues).not.toHaveBeenCalled();
  });
});
