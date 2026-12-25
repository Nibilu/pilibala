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

  // ── AMB-530: typed approval_wait transcript events ──────────────────────
  it("emits waiting and resolved events with the parked card identity", async () => {
    const events: Array<Record<string, unknown>> = [];
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }, { kind: "reject_once" }]),
      permissionMode: "approve-reads",
      emitEvent: async (event) => {
        events.push(event);
      },
      onToolApproval: async (request) => {
        await request.onApprovalCard?.({
          approvalId: "appr-1",
          approvalNo: "APPR-7",
          summary: "Approve edit to src/a.ts",
        });
        return { choice: "allow_once" };
      },
    });
    expect(decision).toEqual({ outcome: "allow_once" });
    expect(events).toEqual([
      {
        type: "acpx.approval_wait",
        phase: "waiting",
        toolName: "Edit file src/a.ts",
        approvalId: "appr-1",
        approvalNo: "APPR-7",
        summary: "Approve edit to src/a.ts",
      },
      {
        type: "acpx.approval_wait",
        phase: "resolved",
        toolName: "Edit file src/a.ts",
        approvalId: "appr-1",
        approvalNo: "APPR-7",
        summary: "Approve edit to src/a.ts",
        outcome: "approved",
      },
    ]);
  });

  it("emits a denied resolution for a board reject", async () => {
    const events: Array<Record<string, unknown>> = [];
    await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }, { kind: "reject_once" }]),
      permissionMode: "approve-reads",
      emitEvent: async (event) => {
        events.push(event);
      },
      onToolApproval: async (request) => {
        await request.onApprovalCard?.({ approvalId: "appr-2", approvalNo: null, summary: "Deny this" });
        return { choice: "reject_once" };
      },
    });
    expect(events).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ phase: "resolved", outcome: "denied", approvalId: "appr-2" });
  });

  it("settles the wait as cancelled when the run ends before a decision", async () => {
    const events: Array<Record<string, unknown>> = [];
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      emitEvent: async (event) => {
        events.push(event);
      },
      onToolApproval: async (request) => {
        await request.onApprovalCard?.({ approvalId: "appr-3", approvalNo: "APPR-9", summary: null });
        return null;
      },
    });
    expect(decision).toEqual({ outcome: "cancel" });
    expect(events).toHaveLength(2);
    expect(events.at(-1)).toMatchObject({ phase: "resolved", outcome: "cancelled", approvalId: "appr-3" });
  });

  it("emits nothing when the host never reports a card", async () => {
    const events: Array<Record<string, unknown>> = [];
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      emitEvent: async (event) => {
        events.push(event);
      },
      onToolApproval: async () => ({ choice: "allow_once" }),
    });
    expect(decision).toEqual({ outcome: "allow_once" });
    expect(events).toEqual([]);
  });

  it("never fails the gate on a failing event sink", async () => {
    const decision = await bridgeAcpxPermissionRequest({
      request: makeRequest([{ kind: "allow_once" }]),
      permissionMode: "approve-reads",
      emitEvent: async () => {
        throw new Error("sink down");
      },
      onToolApproval: async (request) => {
        await request.onApprovalCard?.({ approvalId: "appr-4", approvalNo: "APPR-11", summary: "boom" });
        return { choice: "allow_once" };
      },
    });
    expect(decision).toEqual({ outcome: "allow_once" });
  });
});
