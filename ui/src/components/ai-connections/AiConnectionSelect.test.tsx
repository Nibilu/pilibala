// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { AiConnectionSelect } from "./AiConnectionSelect";
import { replayLeaks } from "@/lib/analytics/replay-recording.test-utils";
import type { ComponentProps } from "react";

vi.mock("@/pages/apps/AppLogo", () => ({ AppLogo: () => null }));

let root: Root;
let container: HTMLDivElement;
beforeEach(() => {
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(() => { flushSync(() => root.unmount()); container.remove(); });

async function openConnections(props: Partial<ComponentProps<typeof AiConnectionSelect>> = {}) {
  flushSync(() => root.render(<AiConnectionSelect requirement={{ companyId: "company", provider: "openrouter" }}
    connections={[]} currentUserId="user" agentId="agent" agentName="Nova" adapterType="opencode_local"
    onChange={vi.fn()} onConnect={vi.fn()} {...props} />));
  const trigger = container.querySelector<HTMLElement>('[role="combobox"][aria-label="Connection"]')!;
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await new Promise(resolve => setTimeout(resolve, 0));
  flushSync(() => {});
  return [...document.querySelectorAll<HTMLElement>('[role="option"]')];
}

it("filters OpenRouter accounts against the chosen OpenCode model", async () => {
  const options = await openConnections({ model: "zai/glm-5", connections: [{
    id: "router", grantId: "grant", companyId: "company", provider: "openrouter", method: "api_key",
    name: "Router account", ownership: "shared", status: "connected",
  }] });
  // Fork AMB-431: harness-incompatible accounts stay visible but disabled.
  const routerOption = options.find(option => option.textContent?.includes("Router account"));
  expect(Boolean(routerOption)).toBe(true);
  expect(routerOption?.getAttribute("aria-disabled") ?? routerOption?.getAttribute("data-disabled")).toBeTruthy();
  expect(options.some(option => option.textContent?.includes("Responsible user"))).toBe(false);
});

it("disables the old subscription after switching harnesses", async () => {
  const props = {
    requirement: { companyId: "company", provider: "anthropic" as const },
    connections: [{ id: "claude", grantId: "grant", companyId: "company", provider: "anthropic" as const,
      method: "subscription" as const, name: "Claude subscription", ownership: "shared" as const, status: "connected" as const }],
    value: { mode: "shared" as const, provider: "anthropic" as const, method: "subscription" as const, connectionId: "claude", grantId: "grant" },
    currentUserId: "user", agentId: "agent", agentName: "Nova", onChange: vi.fn(), onConnect: vi.fn(),
  };
  flushSync(() => root.render(<AiConnectionSelect {...props} adapterType="claude_local" />));
  const options = await openConnections({ ...props, adapterType: "opencode_local" });
  const oldAccount = options.find(option => option.textContent?.includes("Claude subscription"));
  expect(oldAccount?.getAttribute("aria-disabled")).toBe("true");
  expect(oldAccount?.textContent).toContain("Incompatible with this harness and model");
  flushSync(() => oldAccount!.click());
  expect(props.onChange).not.toHaveBeenCalled();
});

it.each(["anthropic", "openai", "google", "openrouter"] as const)("offers %s API accounts for Pi before a model is chosen", async provider => {
  const options = await openConnections({ adapterType: "pi_local", connections: [{
    id: "key", grantId: "grant", companyId: "company", provider, method: "api_key",
    name: "Supported API account", ownership: "shared", status: "connected",
  }] });
  expect(options.some(option => option.textContent?.includes("Supported API account"))).toBe(true);
});

it.each(["anthropic", "openai", "google", "xai", "openrouter"] as const)("offers %s API accounts for OpenCode before a model is chosen", async provider => {
  const options = await openConnections({ adapterType: "opencode_local", connections: [{
    id: "key", grantId: "grant", companyId: "company", provider, method: "api_key",
    name: "Supported OpenCode API account", ownership: "shared", status: "connected",
  }] });
  expect(options.some(option => option.textContent?.includes("Supported OpenCode API account"))).toBe(true);
});

it("offers Antigravity API keys for Google OpenCode models and rejects Antigravity subscriptions", async () => {
  const connections = [
    { id: "google-key", grantId: "grant-key", companyId: "company", provider: "google" as const, method: "api_key" as const,
      name: "Antigravity API key", ownership: "shared" as const, status: "connected" as const },
    { id: "google-sub", grantId: "grant-sub", companyId: "company", provider: "google" as const, method: "subscription" as const,
      name: "Antigravity OAuth", ownership: "shared" as const, status: "connected" as const },
  ];
  const googleOptions = await openConnections({ adapterType: "opencode_local", model: "google/gemini-2.5-flash", connections });
  expect(googleOptions.some(option => option.textContent?.includes("Antigravity API key"))).toBe(true);
  // Fork AMB-431: the incompatible Antigravity OAuth stays visible but disabled.
  const oauthOption = googleOptions.find(option => option.textContent?.includes("Antigravity OAuth"));
  expect(Boolean(oauthOption)).toBe(true);
  expect(oauthOption?.getAttribute("aria-disabled") ?? oauthOption?.getAttribute("data-disabled")).toBeTruthy();

  const openaiOptions = await openConnections({ adapterType: "opencode_local", model: "openai/gpt-5", connections });
  // Fork AMB-431: incompatible accounts remain visible-disabled, never silently hidden.
  const antigravityKey = openaiOptions.find(option => option.textContent?.includes("Antigravity API key"));
  expect(Boolean(antigravityKey)).toBe(true);
  expect(antigravityKey?.getAttribute("aria-disabled") ?? antigravityKey?.getAttribute("data-disabled")).toBeTruthy();
});

it("uses the actual default account's sign-in method for harness compatibility", async () => {
  const options = await openConnections({ adapterType: "gemini_local", requirement: { companyId: "company", provider: "google" }, connections: [{
    id: "google", grantId: "grant", companyId: "company", provider: "google", method: "subscription",
    name: "Antigravity subscription", ownership: "personal", ownerUserId: "user", isDefault: true, status: "connected",
  }] });
  expect(options.some(option => option.textContent?.includes("Responsible user"))).toBe(false);
});

it("puts the connect action beside the missing-default message", () => {
  const connect = vi.fn();
  flushSync(() => root.render(<AiConnectionSelect requirement={{ companyId: "company", provider: "anthropic" }}
    connections={[]} currentUserId="user" agentId="agent" agentName="Nova" adapterType="claude_local"
    value={{ provider: "anthropic", method: "subscription", mode: "responsible_user" }} onChange={vi.fn()} onConnect={connect} />));
  const alert = container.querySelector('[role="alert"]')!;
  const button = alert.querySelector<HTMLButtonElement>("button");
  expect(button?.textContent).toBe("Connect an account");
  flushSync(() => button!.click());
  expect(connect).toHaveBeenCalledOnce();
});

it("masks the selected connection in the trigger and the account labels in the open list", async () => {
  const connections = [
    { id: "selected", grantId: "selected-grant", companyId: "company", provider: "anthropic" as const, method: "api_key" as const,
      name: "Claude key", accountLabel: "wren.halloway@example.test", ownership: "shared" as const, status: "connected" as const },
    { id: "other", grantId: "other-grant", companyId: "company", provider: "anthropic" as const, method: "api_key" as const,
      name: "Claude backup", accountLabel: "ivo.castellan@example.test", ownership: "shared" as const, status: "connected" as const },
  ];
  flushSync(() => root.render(<AiConnectionSelect requirement={{ companyId: "company", provider: "anthropic" }}
    connections={connections} currentUserId="user" agentId="agent" agentName="Nova" adapterType="claude_local"
    value={{ provider: "anthropic", method: "api_key", mode: "shared", connectionId: "selected", grantId: "selected-grant" }}
    onChange={vi.fn()} onConnect={vi.fn()} />));
  const trigger = container.querySelector<HTMLElement>('[role="combobox"][aria-label="Connection"]')!;
  expect(replayLeaks("wren.halloway@example.test", trigger)).toEqual({ rendered: true, recorded: false });
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await new Promise(resolve => setTimeout(resolve, 0));
  flushSync(() => {});
  expect(document.querySelectorAll('[role="option"]').length).toBeGreaterThan(0);
  expect(replayLeaks("ivo.castellan@example.test", document.body)).toEqual({ rendered: true, recorded: false });
  expect(replayLeaks("wren.halloway@example.test", document.body)).toEqual({ rendered: true, recorded: false });
  // Fork copy: the CTA is "Create a connection…" (upstream says "Connect an account…").
  expect(replayLeaks("Create a connection", document.body)).toEqual({ rendered: true, recorded: false });
});

it("co-renders Default connection and Use harness sign-in when both feeds are wired", async () => {
  // Graft map §4-2: fork onClear and origin onUseHarnessAuth are independent
  // feeds — the combined trigger mapping must keep BOTH options selectable.
  const onClear = vi.fn();
  const onUseHarnessAuth = vi.fn();
  const options = await openConnections({ onClear, onUseHarnessAuth });
  const defaultOption = options.find(option => option.textContent?.includes("Default connection"));
  const harnessOption = options.find(option => option.textContent?.includes("Use harness sign-in"));
  expect(Boolean(defaultOption)).toBe(true);
  expect(Boolean(harnessOption)).toBe(true);
  // Trigger shows Default connection (onClear wins the no-value mapping).
  const trigger = container.querySelector<HTMLElement>('[role="combobox"][aria-label="Connection"]')!;
  expect(trigger.textContent).toContain("Default connection");
  flushSync(() => harnessOption!.click());
  expect(onUseHarnessAuth).toHaveBeenCalledOnce();
  expect(onClear).not.toHaveBeenCalled();
});

it("clears the binding when the Default connection option is picked", async () => {
  const onClear = vi.fn();
  const options = await openConnections({ onClear, value: { provider: "openrouter", method: "api_key", mode: "shared", connectionId: "router", grantId: "grant" }, connections: [{
    id: "router", grantId: "grant", companyId: "company", provider: "openrouter", method: "api_key",
    name: "Router account", ownership: "shared", status: "connected",
  }] });
  const defaultOption = options.find(option => option.textContent?.includes("Default connection"));
  expect(Boolean(defaultOption)).toBe(true);
  flushSync(() => defaultOption!.click());
  expect(onClear).toHaveBeenCalledOnce();
});

it("revives Use harness sign-in for the NewAgentSetup multi-provider feed", async () => {
  // AMB-452 dead-feed fix: NewAgentSetup passes onUseHarnessAuth (without
  // onClear) — the fork-era Select accepted the prop but never rendered the
  // option, so the create flow's harness sign-in affordance was unreachable.
  const onUseHarnessAuth = vi.fn();
  // Unbound: the trigger itself maps to the harness_auth state…
  await openConnections({ onUseHarnessAuth });
  const trigger = container.querySelector<HTMLElement>('[role="combobox"][aria-label="Connection"]')!;
  expect(trigger.textContent).toContain("Use harness sign-in");
  // …and bound: picking the option hands control back to the harness feed.
  const options = await openConnections({
    onUseHarnessAuth,
    value: { provider: "openrouter", method: "api_key", mode: "shared", connectionId: "router", grantId: "grant" },
    connections: [{
      id: "router", grantId: "grant", companyId: "company", provider: "openrouter", method: "api_key",
      name: "Router account", ownership: "shared", status: "connected",
    }],
  });
  const harnessOption = options.find(option => option.textContent?.includes("Use harness sign-in"));
  expect(Boolean(harnessOption)).toBe(true);
  flushSync(() => harnessOption!.click());
  expect(onUseHarnessAuth).toHaveBeenCalledOnce();
});
