// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ChannelBadge } from "./ChannelBadge";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
  vi.restoreAllMocks();
});

function render(node: ReactNode) {
  act(() => root.render(node));
}

describe("ChannelBadge", () => {
  it("names a known provider and renders its bundled mark slot", () => {
    render(<ChannelBadge provider="slack" />);
    const badge = container.querySelector("span[title='Slack']");
    expect(badge).not.toBeNull();
    expect(badge?.textContent).toContain("Slack");
  });

  it("maps every chat provider to a display name", () => {
    for (const provider of ["slack", "github", "discord", "microsoft-teams", "telegram", "speko", "agentmail", "imessage-photon"]) {
      render(<ChannelBadge provider={provider} />);
      expect(container.textContent).not.toContain("Chat channel");
    }
  });

  it("falls back to the generic channel badge for an unknown provider", () => {
    render(<ChannelBadge provider={"some-future-provider"} />);
    expect(container.querySelector("span[title='Chat channel']")).not.toBeNull();
    expect(container.textContent).toContain("Chat channel");
  });

  it("falls back to the generic channel badge when no provider is known", () => {
    render(<ChannelBadge provider={null} />);
    expect(container.querySelector("span[title='Chat channel']")).not.toBeNull();
  });
});
