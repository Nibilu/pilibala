import { describe, expect, it, vi } from "vitest";
import { bridgeAcpxPermissionRequest } from "./permission-bridge.js";
import type { AcpPermissionRequest } from "acpx/runtime";

function makeRequest(options: Array<{ kind: string; optionId?: string; name?: string }>, toolCallId = "call-1"): AcpPermissionRequest {
  return {
    sessionId: "sess-1",
    inferredKind: undefined,
    raw: {
      sessionId: "sess-1",
      title: "Approve operation",
      options: options.map((option, index) => ({
        optionId: option.optionId ?? `opt-${index}`,
        kind: option.kind,
        name: option.name ?? option.kind,
      })) as never,
      toolCall: { toolCallId, title: "Edit file src/a.ts" },
    } as never,
  };
}

describe("bridgeAcpxPermissionRequest", () => {
  it("bridges escalated requests to the board gate in approve-reads mode", async () => {
    const onToolApproval = vi.fn(async (request) => {
      expect(request.acpSessionId).toBe("sess-1");
      expect(request.source).toBe("acpx");
      expect(request.requestId).toBe("acpx:call-1");
      expect(request.choices).toContain("allow_once");
      expect(request.choices).toContain("cancel");
      return { choice: "allow_once" };
    });
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }, { kind: "reject_once" }]),
      permissionMode: "approve-reads",
      onToolApproval,
    });
    expect(decision).toEqual({ outcome: "allow_once" });
    expect(onToolApproval).toHaveBeenCalledOnce();
  });

  it("stays dormant in approve-all and deny-all modes (previous behavior preserved)", async () => {
    const onToolApproval = vi.fn();
    for (const permissionMode of ["approve-all", "deny-all"] as const) {
      const decision = await bridgeAcpxPermissionRequest({
        request: makeRequest([{ kind: "allow_once" }]),
        permissionMode,
        onToolApproval,
      });
      expect(decision).toBeUndefined();
    }
    expect(onToolApproval).not.toHaveBeenCalled();
  });

  it("defers to the mode resolver when no gate is wired", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
    });
    expect(decision).toBeUndefined();
  });

  it("cancels the parked request when the run ends before a decision", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      onToolApproval: async () => null,
    });
    expect(decision).toEqual({ outcome: "cancel" });
  });

  it("cancels on an unrecognized choice (fail closed)", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      onToolApproval: async () => ({ choice: "allow_always" }),
    });
    expect(decision).toEqual({ outcome: "cancel" });
  });

  it("defers to the mode resolver on malformed options", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "explode" }]),
      permissionMode: "approve-reads",
      onToolApproval: async () => ({ choice: "allow_once" }),
    });
    expect(decision).toBeUndefined();
  });

  it("defers to the mode resolver when the gate throws, without failing the run", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      onToolApproval: async () => {
        throw new Error("gate down");
      },
    });
    expect(decision).toBeUndefined();
  });
});
