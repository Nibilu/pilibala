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

describe("LinkedApprovalsStrip (AMB-462 design rev.2)", () => {
  it("force-renders only the approvals that need a person — auto-consented and resolved cards stay out", () => {
    stubMatchMedia(false);
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[
          approvalFixture(),
          approvalFixture({ id: "appr-auto", status: "approved", payload: { approvalNo: "AMB-455_1", summary: "edit src/a.ts" } }),
          approvalFixture({ id: "appr-rej", status: "rejected", payload: { approvalNo: "AMB-455_2", summary: "terminal · rm" } }),
        ]}
        agentMap={new Map()}
      />,
    );
    const strip = container.querySelector("[data-testid='linked-approvals-strip']");
    expect(strip).not.toBeNull();
    const rows = Array.from(strip!.querySelectorAll("[data-testid^='approval-timeline-row-']"));
    expect(rows.map((row) => row.getAttribute("data-testid"))).toEqual(["approval-timeline-row-AMB-455_3"]);
    expect(strip!.textContent).not.toContain("AMB-455_1");
    expect(strip!.textContent).not.toContain("AMB-455_2");
  });

  it("renders nothing once every linked card is resolved", () => {
    stubMatchMedia(false);
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[approvalFixture({ status: "approved" })]}
        agentMap={new Map()}
      />,
    );
    expect(container.querySelector("[data-testid='linked-approvals-strip']")).toBeNull();
  });

  it("wraps long operation summaries instead of clipping them at the view width", () => {
    stubMatchMedia(false);
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[approvalFixture()]}
        agentMap={new Map()}
      />,
    );
    const row = container.querySelector("[data-testid='approval-timeline-row-AMB-455_3']")!;
    const headline = row.querySelector("span.flex-1") as HTMLElement;
    expect(headline.className).toContain("break-words");
    expect(headline.className).toContain("whitespace-normal");
    expect(headline.className).not.toContain("truncate");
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
