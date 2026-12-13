// @vitest-environment jsdom

import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Approval } from "@pilibalaai/shared";
import { ThemeProvider } from "../context/ThemeContext";
import { LinkedApprovalsStrip } from "./LinkedApprovalsStrip";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function stubMatchMedia(matches: boolean) {
  Object.defineProperty(window, "matchMedia", {
    configurable: true,
    writable: true,
    value: (query: string) => ({
      matches,
      media: query,
      onchange: null,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      addListener: vi.fn(),
      removeListener: vi.fn(),
      dispatchEvent: () => false,
    }),
  });
}

async function act(callback: () => void | Promise<void>) {
  let result: void | Promise<void> = undefined;
  flushSync(() => {
    result = callback();
  });
  await result;
}

let roots: Root[] = [];

afterEach(async () => {
  for (const root of roots) {
    await act(async () => root.unmount());
  }
  roots = [];
  document.body.innerHTML = "";
});

function approvalFixture(overrides: Partial<Approval> = {}): Approval {
  return {
    id: "appr-1",
    companyId: "co-1",
    type: "request_board_approval",
    status: "pending",
    payload: {
      approvalNo: "AMB-455_3",
      summary: "terminal · systemctl status nginx",
      choices: ["once", "allow_always", "deny"],
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  } as unknown as Approval;
}

function renderStrip(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  flushSync(() => root.render(<ThemeProvider>{node}</ThemeProvider>));
  return container;
}

describe("LinkedApprovalsStrip (AMB-462 revised design)", () => {
  it("renders one compact row per linked approval and stays empty without any", () => {
    stubMatchMedia(false);
    const empty = renderStrip(
      <LinkedApprovalsStrip approvals={[]} agentMap={new Map()} />,
    );
    expect(empty.querySelector("[data-testid='linked-approvals-strip']")).toBeNull();

    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[approvalFixture(), approvalFixture({ id: "appr-2", status: "approved", payload: { approvalNo: "AMB-455_1", summary: "terminal · ls" } })]}
        agentMap={new Map()}
      />,
    );
    const strip = container.querySelector("[data-testid='linked-approvals-strip']");
    expect(strip).not.toBeNull();
    expect(strip!.querySelectorAll("[data-testid^='approval-timeline-row-']").length).toBe(2);
    expect(strip!.textContent).toContain("AMB-455_3");
    expect(strip!.textContent).toContain("terminal · systemctl status nginx");
    expect(strip!.textContent).toContain("AMB-455_1");
  });

  it("forwards the explicit scope choice and deny to the decision handlers", async () => {
    stubMatchMedia(false);
    const onDecide = vi.fn();
    const onReject = vi.fn();
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[approvalFixture()]}
        agentMap={new Map()}
        onDecide={onDecide}
        onReject={onReject}
      />,
    );
    const row = container.querySelector("[data-testid='approval-timeline-row-AMB-455_3']") as HTMLButtonElement;
    await act(async () => row.click());
    await vi.waitFor(() => {
      expect(document.querySelector("[role='dialog']")).not.toBeNull();
    });
    const dialog = document.querySelector("[role='dialog']")!;
    const findButton = (label: string) =>
      Array.from(dialog.querySelectorAll("button")).find((button) => button.textContent === label)!;
    await act(async () => findButton("This session").click());
    expect(onDecide).toHaveBeenCalledWith("appr-1", "this_session");
    await act(async () => findButton("Deny").click());
    expect(onReject).toHaveBeenCalledWith("appr-1");
  });
});
