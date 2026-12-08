import { describe, expect, it } from "vitest";
import { connectionAgentInstructionsSchema } from "./connection-instructions.js";
import { isSamePilibalaInstance, pilibalaPeerAgentInstructions, pilibalaPeerFromMcpUrl, pilibalaPeerInstructionTemplate } from "./pilibala-peer.js";
describe("pilibalaPeerFromMcpUrl", () => {
    it.each([
        ["https://acme.pilibala.app/mcp/pilibala", "acme", "acme Pilibala"],
        ["https://pilibala.staging.pilibala.app/mcp/pilibala/", "staging", "staging Pilibala"],
        ["https://pc.example.com/mcp/pilibala", "pc", "pc Pilibala"],
        ["https://example.com/mcp/pilibala", "example", "example Pilibala"],
        ["http://localhost:3101/mcp/pilibala", "localhost-3101", "localhost-3101 Pilibala"],
        ["http://127.0.0.1:3101/mcp/pilibala", "127-0-0-1-3101", "127-0-0-1-3101 Pilibala"],
        ["https://pilibala.app/mcp/pilibala", "pilibala", "Pilibala pilibala.app"],
    ])("names %s after the instance it reaches", (url, label, name) => {
        expect(pilibalaPeerFromMcpUrl(url)).toMatchObject({ label, name });
    });
    it("derives a tool prefix from the address, with the distinctive part first", () => {
        expect(pilibalaPeerFromMcpUrl("https://acme.pilibala.app/mcp/pilibala")?.toolNamespace).toBe("acme-pilibala");
        expect(pilibalaPeerFromMcpUrl("https://pilibala.app/mcp/pilibala")?.toolNamespace).toBe("pilibala");
    });
    it.each([
        "https://acme.pilibala.app/mcp",
        "https://acme.pilibala.app/mcp/pilibala/extra",
        "https://mcp.example.com/sse",
        "ftp://acme.pilibala.app/mcp/pilibala",
        "not a url",
        "",
        null,
    ])("ignores %s", (url) => {
        expect(pilibalaPeerFromMcpUrl(url)).toBeNull();
    });
});
describe("isSamePilibalaInstance", () => {
    const peer = (url) => pilibalaPeerFromMcpUrl(url);
    it("matches the instance's own public origin", () => {
        expect(isSamePilibalaInstance(peer("https://acme.pilibala.app/mcp/pilibala"), [null, "https://acme.pilibala.app"])).toBe(true);
    });
    it("treats loopback hostnames on the same port as the same instance", () => {
        expect(isSamePilibalaInstance(peer("http://127.0.0.1:3100/mcp/pilibala"), ["http://localhost:3100"])).toBe(true);
    });
    it("keeps another local instance on a different port distinct", () => {
        expect(isSamePilibalaInstance(peer("http://localhost:3101/mcp/pilibala"), ["http://localhost:3100"])).toBe(false);
    });
    it("keeps another hosted instance distinct", () => {
        expect(isSamePilibalaInstance(peer("https://bob.pilibala.app/mcp/pilibala"), ["https://acme.pilibala.app", "not a url"])).toBe(false);
    });
});
describe("pilibalaPeerAgentInstructions", () => {
    it("names the other instance, steers own work back home, and fits the instruction limits", () => {
        const instructions = pilibalaPeerAgentInstructions(peer());
        expect(connectionAgentInstructionsSchema.parse(instructions)).toEqual(instructions);
        expect(instructions.enabled).toBe(true);
        expect(instructions.template).toEqual({ id: "pilibala.peer", version: 1 });
        expect(instructions.text).toBe(pilibalaPeerInstructionTemplate(peer()).text);
        expect(instructions.text).toContain("https://acme.pilibala.app");
        expect(instructions.text).toContain("not the Pilibala you work in");
        expect(instructions.text).toContain("keep using your own Pilibala tools");
    });
    function peer() {
        return pilibalaPeerFromMcpUrl("https://acme.pilibala.app/mcp/pilibala");
    }
});
//# sourceMappingURL=paperclip-peer.test.js.map