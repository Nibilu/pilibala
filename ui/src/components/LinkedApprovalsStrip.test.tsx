// @vitest-environment jsdom

import { createRoot, type Root } from "react-dom/client";
import { MemoryRouter } from "react-router-dom";
import { CompanyProvider } from "../context/CompanyContext";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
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
      summary: "edit …/ui/ApprovalCard.tsx",
      choices: ["allow_once", "allow_always", "cancel"],
    },
    createdAt: new Date("2026-12-14T10:00:00Z").toISOString(),
    updatedAt: new Date("2026-12-14T10:00:00Z").toISOString(),
    ...overrides,
  } as unknown as Approval;
}

function renderStrip(node: React.ReactNode) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  // The cards render a router Link ("View details") — wrap in a MemoryRouter
  // like the other Link-rendering component suites do.
  flushSync(() => root.render(
    <MemoryRouter>
      <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
        <CompanyProvider>
          <ThemeProvider>{node}</ThemeProvider>
        </CompanyProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  ));
  return container;
}

function findButton(scope: ParentNode, label: string): HTMLButtonElement | null {
  // jsdom's innerText is unreliable here — match on textContent like the
  // other component suites do.
  return Array.from(scope.querySelectorAll("button")).find((button) => (button.textContent || "").trim() === label) ?? null;
}

describe("LinkedApprovalsStrip (AMB-462 design rev.3)", () => {
  it("renders the /approvals-consistent notification card for the newest person-actionable card and hides resolved ones", () => {
    stubMatchMedia(false);
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[
          approvalFixture({ id: "appr-auto", status: "approved", payload: { approvalNo: "AMB-455_1", summary: "edit …/x.ts" } }),
          approvalFixture({ id: "appr-rej", status: "rejected", payload: { approvalNo: "AMB-455_2", summary: "terminal · rm" } }),
          approvalFixture({ payload: { approvalNo: "AMB-455_3", summary: "edit …/ui/ApprovalCard.tsx", choices: ["allow_once", "this_session", "allow_always", "deny"], remindedAt: "2026-12-14T10:11:00.000Z" } }),
        ]}
        agentMap={new Map()}
        onDecide={vi.fn()}
        onReject={vi.fn()}
      />,
    );
    const strip = container.querySelector("[data-testid='linked-approvals-strip']");
    expect(strip).not.toBeNull();
    // User ruling 2026-12-26 (AMB-516): the strip reuses the /approvals
    // pending layout — full-width card grid, not the chat-bubble 75% cap.
    expect(strip!.className).toContain("grid");
    expect(strip!.className).toContain("gap-3");
    expect(strip!.className).not.toContain("max-w-[75%]");
    // resolved / auto-consented cards stay out
    expect(strip!.textContent).not.toContain("AMB-455_1");
    expect(strip!.textContent).not.toContain("AMB-455_2");
    // the /approvals-consistent card: number badge + four explicit scopes
    expect(strip!.textContent).toContain("AMB-455_3");
    expect(strip!.textContent).toContain("edit …/ui/ApprovalCard.tsx");
    expect(strip!.textContent).toContain("Still waiting for a decision");
    expect(findButton(strip!, "Allow once")).not.toBeNull();
    expect(findButton(strip!, "This session")).not.toBeNull();
    expect(findButton(strip!, "Always")).not.toBeNull();
    expect(findButton(strip!, "Deny")).not.toBeNull();
  });

  it("stacks multiple pending cards: newest expanded, older behind a counter until expanded", async () => {
    stubMatchMedia(false);
    const container = renderStrip(
      <LinkedApprovalsStrip
        approvals={[
          approvalFixture({ id: "appr-old", payload: { approvalNo: "AMB-455_2", summary: "edit …/b.ts" }, updatedAt: new Date("2026-12-14T09:00:00Z") }),
          approvalFixture({ payload: { approvalNo: "AMB-455_3", summary: "edit …/a.ts" }, updatedAt: new Date("2026-12-14T10:00:00Z") }),
        ]}
        agentMap={new Map()}
      />,
    );
    const strip = container.querySelector("[data-testid='linked-approvals-strip']")!;
    expect(strip.textContent).toContain("AMB-455_3"); // newest expanded
    expect(strip.textContent).not.toContain("AMB-455_2"); // older collapsed
    const expand = container.querySelector("[data-testid='linked-approvals-expand']") as HTMLButtonElement;
    expect(expand.textContent).toContain("另有 1 张更早的待审批");
    await act(async () => expand.click());
    expect(strip.textContent).toContain("AMB-455_2");
    expect(container.querySelector("[data-testid='linked-approvals-expand']")).toBeNull();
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
    const strip = container.querySelector("[data-testid='linked-approvals-strip']")!;
    await act(async () => findButton(strip, "This session")!.click());
    expect(onDecide).toHaveBeenCalledWith("appr-1", "this_session");
    await act(async () => findButton(strip, "Deny")!.click());
    expect(onReject).toHaveBeenCalledWith("appr-1");
  });
});
