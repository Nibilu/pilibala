// @vitest-environment jsdom

import { createRoot, type Root } from "react-dom/client";
import { flushSync } from "react-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { Approval } from "@pilibalaai/shared";
import { ThemeProvider } from "../context/ThemeContext";
import { ApprovalTimelineRow } from "./ApprovalTimelineRow";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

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

function approvalFixture(overrides: Partial<Approval> = {}): Approval {
  return {
    id: "appr-1",
    companyId: "co-1",
    type: "request_board_approval",
    status: "pending",
    payload: {
      approvalNo: "AMB-455_3",
      summary: "terminal · systemctl status nginx",
      choices: ["allow_once", "allow_always", "cancel"],
    },
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    ...overrides,
  } as unknown as Approval;
}

function renderRow(approval: Approval, handlers: { onDecide?: (choice: string) => void; onReject?: () => void } = {}) {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const root = createRoot(container);
  roots.push(root);
  flushSync(() =>
    root.render(
      <ThemeProvider>
        <ApprovalTimelineRow
          approval={approval}
          requesterAgent={null}
          onDecide={handlers.onDecide}
          onReject={handlers.onReject}
        />
      </ThemeProvider>,
    ),
  );
  return container;
}

describe("ApprovalTimelineRow (AMB-462)", () => {
  it("renders the compact number · summary · status row and opens the desktop overlay with the three decision buttons", async () => {
    stubMatchMedia(false);
    const onDecide = vi.fn();
    const container = renderRow(approvalFixture(), { onDecide, onReject: vi.fn() });
    const row = container.querySelector("[data-testid='approval-timeline-row-AMB-455_3']") as HTMLButtonElement | null;
    expect(row).not.toBeNull();
    expect(row!.textContent).toContain("AMB-455_3");
    expect(row!.textContent).toContain("terminal · systemctl status nginx");
    expect(row!.textContent).toContain("pending");

    await act(async () => row!.click());
    // Radix mounts the overlay through effects — poll instead of assuming sync.
    await vi.waitFor(() => {
      expect(document.querySelector("[role='dialog']")).not.toBeNull();
    });
    const dialog = document.querySelector("[role='dialog']")!;
    expect(dialog.textContent).toContain("AMB-455_3");
    const labels = Array.from(dialog.querySelectorAll("button")).map((button) => button.textContent);
    expect(labels).toContain("Allow once");
    expect(labels).toContain("This session");
    expect(labels).toContain("Always");
    expect(labels).toContain("Reject");

    const allowOnce = Array.from(dialog!.querySelectorAll("button")).find((button) => button.textContent === "Allow once")!;
    await act(async () => allowOnce.click());
    expect(onDecide).toHaveBeenCalledWith("once");
  });

  it("opens a bottom sheet instead of a centered dialog on mobile viewports (AMB-462)", async () => {
    stubMatchMedia(true);
    renderRow(approvalFixture(), { onDecide: vi.fn() });
    const row = document.querySelector("[data-testid='approval-timeline-row-AMB-455_3']") as HTMLButtonElement;
    await act(async () => row.click());
    await vi.waitFor(() => {
      expect(document.querySelector("[role='dialog']")).not.toBeNull();
    });
    const overlay = document.querySelector("[role='dialog']")!;
    expect(overlay.textContent).toContain("terminal · systemctl status nginx");
    expect(overlay.textContent).toContain("Allow once");
  });

  it("keeps resolved cards read-only inside the overlay", async () => {
    stubMatchMedia(false);
    const onDecide = vi.fn();
    renderRow(approvalFixture({ status: "approved" }), { onDecide, onReject: vi.fn() });
    const row = document.querySelector("[data-testid='approval-timeline-row-AMB-455_3']") as HTMLButtonElement;
    await act(async () => row.click());
    await vi.waitFor(() => {
      expect(document.querySelector("[role='dialog']")).not.toBeNull();
    });
    const overlay = document.querySelector("[role='dialog']")!;
    const labels = Array.from(overlay.querySelectorAll("button")).map((button) => button.textContent);
    expect(labels).not.toContain("Allow once");
    expect(labels).not.toContain("This session");
    expect(labels).not.toContain("Always");
    expect(labels).not.toContain("Reject");
    expect(onDecide).not.toHaveBeenCalled();
  });
});
