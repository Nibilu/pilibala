// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { ComponentProps } from "react";
import type { AiManagedConnectionSummary } from "@pilibalaai/shared";
import { isAiConnectionCompatible } from "@pilibalaai/shared";
import type { AiProviderSetup } from "./AiProviderSetup";
import { AiConnectionField, aiProviderForAdapter } from "./AiConnectionField";
import { ApiError } from "@/api/client";
import { aiConnectionCompatRequirement } from "@/lib/connection-model-linkage";
import { isAiConnectionCompatibleForSelection } from "./model";
import type { AiConnectionCredentialStep } from "./AiConnectionCredentialStep";

const mocks = vi.hoisted(() => ({ list: vi.fn(), setDefault: vi.fn() }));
let credentialProps: ComponentProps<typeof AiConnectionCredentialStep> | undefined;
let wizardProps: ComponentProps<typeof AiProviderSetup> | undefined;
vi.mock("@/api/ai-connections", () => ({ aiConnectionsApi: mocks }));
vi.mock("./AiConnectionCredentialStep", () => ({
  AiConnectionCredentialStep: (props: ComponentProps<typeof AiConnectionCredentialStep>) => {
    credentialProps = props;
    // The merged dialog hands the company-wide access toggle to the credential
    // step as the `defaults` slot — render it so the gating stays assertable.
    return <div>Provider sign-in{props.defaults ?? null}</div>;
  },
}));
vi.mock("./AiProviderSetup", () => ({
  AiProviderSetup: (props: ComponentProps<typeof AiProviderSetup>) => {
    wizardProps = props;
    return <div>Advanced provider setup</div>;
  },
}));
vi.mock("@/pages/apps/AppLogo", () => ({ AppLogo: () => null }));

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
const onChange = vi.fn();
const account = (overrides: Partial<AiManagedConnectionSummary> = {}): AiManagedConnectionSummary => ({
  id: "old-connection", grantId: "old-grant", companyId: "company",
  provider: "anthropic", method: "subscription", name: "My Claude",
  ownership: "personal", ownerUserId: "owner", isDefault: true,
  status: "needs_attention", ...overrides,
});
async function settle() {
  for (let i = 0; i < 5; i++) {
    await new Promise(resolve => setTimeout(resolve, 0));
    flushSync(() => {});
  }
}
async function mount(connections: AiManagedConnectionSummary[], canManageConnections = true, preferAdvanced = false) {
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections, canManageConnections });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Nova" adapterType="claude_local"
      preferAdvanced={preferAdvanced}
      value={{ provider: "anthropic", method: "subscription", mode: "responsible_user" }} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
}
async function click(label: string) {
  if (label === "Connect another account") {
    const trigger = document.querySelector('[role="combobox"][aria-label="Connection"]')!;
    flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
    await settle();
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find(item => item.textContent?.includes("Create a connection"));
    expect(option).toBeDefined();
    flushSync(() => option!.click());
    await settle();
    return;
  }
  const button = Array.from(document.querySelectorAll("button")).find(item => item.textContent === label);
  expect(button, `Missing button: ${label}`).toBeDefined();
  flushSync(() => button!.click());
}
beforeEach(() => {
  vi.clearAllMocks();
  credentialProps = undefined;
  wizardProps = undefined;
  mocks.setDefault.mockResolvedValue({});
  // The merged dialog animates its height via ResizeObserver — jsdom lacks it.
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
  client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
});
afterEach(() => { flushSync(() => root.unmount()); client.clear(); container.remove(); });

// Re-driven for the merged dialog tree: hermes routes its connect affordance
// through openrouter, so the wizard opens directly in advanced mode and the
// fork preset chain lands on AiProviderSetup props (D15/T3 contract).
it("forwards the Hermes provider preset into the advanced wizard", async () => {
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Nova" adapterType="hermes_local"
      initialWizardProvider="gateway" initialWizardProtocol="chat" initialWizardBaseUrl="https://integrate.api.nvidia.com/v1"
      value={undefined} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  await click("Connect another account");
  await settle();
  expect(document.body.textContent).toContain("Advanced provider setup");
  expect(wizardProps).toMatchObject({
    initialProvider: "gateway",
    initialProtocol: "chat",
    initialBaseUrl: "https://integrate.api.nvidia.com/v1",
  });
  // Hermes has no wizard provider without the preset: fallback protocol only.
  wizardProps = undefined;
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Nova" adapterType="hermes_local"
      value={undefined} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  await click("Connect another account");
  await settle();
  expect(wizardProps).toMatchObject({ initialProvider: undefined, initialProtocol: "chat", initialBaseUrl: undefined });
});

it("reconnects the unavailable personal default in place", async () => {
  await mount([account()]);
  await click("Reconnect account");
  expect(credentialProps).toMatchObject({ connectionId: "old-connection", initialMethod: "subscription", fixedMethod: true });
  credentialProps!.onComplete({ connectionId: "old-connection", grantId: "old-grant", method: "subscription" });
  await settle();
  expect(mocks.setDefault).not.toHaveBeenCalled();
  expect(onChange).toHaveBeenCalledWith({ provider: "anthropic", method: "subscription", mode: "responsible_user" });
});

it("identifies duplicate-named accounts before adopting the exact personal grant", async () => {
  const personal = account({ id: "00000000-0000-4000-8000-000000000001", grantId: "00000000-0000-4000-8000-000000000002", provider: "openai", method: "api_key", name: "OpenAI", ownerName: "Avery", status: "connected", isDefault: false });
  const shared = account({ id: "00000000-0000-4000-8000-000000000003", grantId: "00000000-0000-4000-8000-000000000004", provider: "openai", method: "subscription", name: "OpenAI", accountLabel: "engineering@example.test", ownership: "shared", ownerUserId: undefined, status: "connected", isDefault: false });
  const sharedKey = account({ id: "00000000-0000-4000-8000-000000000005", grantId: "00000000-0000-4000-8000-000000000006", provider: "openai", method: "api_key", name: "OpenAI", ownerName: "Engineering", ownership: "shared", ownerUserId: undefined, status: "connected", isDefault: false });
  const unavailable = account({ id: "expired-account", grantId: "expired-grant", provider: "openai", method: "api_key", name: "Expired account", ownerName: "Avery" });
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [shared, personal, sharedKey, unavailable], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Nova" adapterType="codex_local" legacy onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  await click("Choose a managed connection");
  const trigger = container.querySelector('[role="combobox"][aria-label="Connection"]')!;
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await settle();
  const choices = [...document.querySelectorAll<HTMLElement>('[role="option"]')];
  expect(choices.map(choice => choice.textContent)).toContain("OpenAI · API key · Personal · Avery");
  expect(choices.map(choice => choice.textContent)).toContain("OpenAI · ChatGPT subscription · Company shared · engineering@example.test");
  expect(choices.map(choice => choice.textContent)).toContain("OpenAI · API key · Company shared · Engineering");
  expect(choices.find(choice => choice.textContent?.includes("Expired account"))?.getAttribute("aria-disabled")).toBe("true");
  flushSync(() => choices.find(choice => choice.textContent === "OpenAI · API key · Personal · Avery")!.click());
  await settle();
  expect(document.querySelector('[role="dialog"]')?.textContent).toContain("OpenAI · API key · Personal · Avery");
  expect(onChange).not.toHaveBeenCalled();
  await click("Use this binding when saved");
  expect(onChange).toHaveBeenCalledExactlyOnceWith({ provider: "openai", method: "api_key", mode: "delegated", connectionId: personal.id, grantId: personal.grantId });
});

it("opens provider setup directly when connecting from the advanced mode", async () => {
  await mount([], true, true);
  await click("Connect another account");
  expect(document.body.textContent).toContain("Advanced provider setup");
  expect(credentialProps).toBeUndefined();
});

it("selects the returned new grant and actual method before adopting the personal default", async () => {
  await mount([account()]);
  await click("Connect another account");
  expect(document.body.textContent).toContain("default");
  expect(credentialProps).toMatchObject({ connectionId: undefined, allAgents: true });
  let resolveDefault!: () => void;
  mocks.setDefault.mockImplementation(() => new Promise<void>(resolve => { resolveDefault = resolve; }));
  credentialProps!.onComplete({ connectionId: "new-connection", grantId: "new-grant", method: "api_key" });
  await settle();
  expect(mocks.setDefault).toHaveBeenCalledWith("company", "new-grant");
  expect(onChange).not.toHaveBeenCalled();
  resolveDefault();
  await settle();
  expect(onChange).toHaveBeenCalledWith({ provider: "anthropic", method: "api_key", mode: "responsible_user" });
});

it("lets the owner limit a new personal connection to this agent", async () => {
  await mount([]);
  await click("Connect another account");
  const checkbox = document.querySelector<HTMLButtonElement>('[role="checkbox"]')!;
  expect(checkbox).not.toBeNull();
  expect(checkbox.getAttribute("aria-checked")).toBe("true");
  flushSync(() => checkbox.click());
  expect(credentialProps).toMatchObject({ allAgents: false, agentIds: ["agent"] });
});

it("keeps default-update failures visible and retries without another provider login", async () => {
  await mount([account()]);
  await click("Connect another account");
  mocks.setDefault.mockRejectedValueOnce(new Error("Default update failed"));
  credentialProps!.onComplete({ connectionId: "new-connection", grantId: "new-grant", method: "api_key" });
  await settle();
  expect(document.body.textContent).toContain("Default update failed");
  expect(onChange).not.toHaveBeenCalled();
  await click("Retry default selection");
  await settle();
  expect(mocks.setDefault).toHaveBeenCalledTimes(2);
  expect(onChange).toHaveBeenCalledWith({ provider: "anthropic", method: "api_key", mode: "responsible_user" });
});

it("does not offer reconnection for a healthy default or another owner's account", async () => {
  await mount([account({ status: "connected" }), account({ id: "someone-else", ownerUserId: "other" })]);
  expect(document.body.textContent).not.toContain("Reconnect account");
});

it("keeps an ordinary member's new connection scoped to the current agent by default", async () => {
  await mount([], false);
  expect(document.body.textContent).toContain("You have no default account");
  await click("Connect another account");
  expect(document.querySelector<HTMLButtonElement>('[role="checkbox"]')!.disabled).toBe(true);
  expect(credentialProps).toMatchObject({ allAgents: false, agentIds: ["agent"] });
});

it("uses the server's connection-manager permission for company-wide access", async () => {
  await mount([], true);
  await click("Connect another account");
  expect(credentialProps).toMatchObject({ allAgents: true });
});

it("offers Pi account selection before choosing its required model", async () => {
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [], canManageConnections: true });
  expect(aiProviderForAdapter("pi_local")).toBe("openrouter");
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Pi" adapterType="pi_local" model=""
      value={{ provider: "openrouter", method: "api_key", mode: "responsible_user" }} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  expect(document.querySelector('[role="combobox"][aria-label="Connection"]')).not.toBeNull();
  expect(container.textContent).not.toContain("does not support the current harness");
  await click("Connect another account");
  expect(document.body.textContent).toContain("Advanced provider setup");
});

it.each(["openai", "anthropic", "google", "openrouter"] as const)("keeps a matching saved Pi %s API-key account selectable", async provider => {
  const saved = account({ provider, method: "api_key", name: "Pi provider account", accountLabel: "avery@example.test", status: "connected" });
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [saved], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Pi" adapterType="pi_local" model={`${provider}/provider-model`}
      value={{ provider, method: "api_key", mode: "delegated", connectionId: saved.id, grantId: saved.grantId }} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  expect(container.textContent).toContain("Pi provider account");
  expect(container.textContent).not.toContain("incompatible");
  expect(container.textContent).not.toContain("does not support");
  const trigger = container.querySelector('[role="combobox"][aria-label="Connection"]')!;
  expect(trigger.getAttribute("title")).toBe("Pi provider account · API key · Personal · avery@example.test");
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await settle();
  const choice = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node => node.textContent?.includes("Pi provider account"));
  expect(choice).toBeDefined();
  expect(choice?.getAttribute("aria-disabled")).not.toBe("true");
});

it("offers Default connection and clears a chosen custom connection back to the agent default config", async () => {
  const onClear = vi.fn();
  const shared = account({ id: "shared-nvidia", grantId: "shared-nvidia-grant", ownership: "shared", ownerUserId: undefined, status: "connected", isDefault: false, provider: "openai", method: "api_key", name: "Company NVIDIA account" });
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [shared], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Hermi" adapterType="hermes_local" legacy
      value={{ provider: "openai", method: "api_key", mode: "shared", connectionId: shared.id, grantId: shared.grantId }}
      onChange={onChange} onClear={onClear} />
  </QueryClientProvider>));
  await settle();
  const trigger = container.querySelector('[role="combobox"][aria-label="Connection"]')!;
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await settle();
  const option = [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node => node.textContent?.includes("Default connection"));
  expect(option, "Default connection option is missing").toBeDefined();
  flushSync(() => option!.click());
  await settle();
  expect(onClear).toHaveBeenCalledTimes(1);
  expect(onChange).not.toHaveBeenCalled();
});

it("shows Default connection as the current choice when no binding is set", async () => {
  const onClear = vi.fn();
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Hermi" adapterType="hermes_local"
      onChange={onChange} onClear={onClear} />
  </QueryClientProvider>));
  await settle();
  const trigger = container.querySelector('[role="combobox"][aria-label="Connection"]')!;
  expect(trigger.textContent).toContain("Default connection");
});

it("keeps loaded connections usable when a refetch fails during an outage", async () => {
  await mount([account()]);
  expect(document.body.textContent).toContain("Reconnect account");
  mocks.list.mockRejectedValue(new ApiError("Pilibala is restarting.", 503, { error: "tenant_app_unavailable" }));
  await client.invalidateQueries();
  await settle();
  expect(document.body.textContent).toContain("Reconnect account");
  expect(document.body.textContent).not.toContain("Retry connections");
  expect(document.body.textContent).not.toContain("Pilibala is restarting.");
  expect(document.querySelector('[data-query-view="error"]')).toBeNull();
});

it("shows readable copy with a retry when connections cannot be loaded", async () => {
  mocks.list.mockRejectedValueOnce(new ApiError("Request failed: 500", 500, { error: "internal_error" }));
  await mount([account()]);
  const alerts = Array.from(document.querySelectorAll('[role="alert"]')).map(node => node.textContent).join(" ");
  expect(alerts).toContain("An unexpected error occurred");
  expect(document.body.textContent).not.toContain("internal_error");
  expect(document.body.textContent).not.toContain("Request failed: 500");
  expect(document.body.textContent).not.toContain("Reconnect account");
  await click("Retry connections");
  await settle();
  expect(mocks.list).toHaveBeenCalledTimes(2);
  expect(document.body.textContent).toContain("Reconnect account");
  expect(document.body.textContent).not.toContain("Retry connections");
});

it("keeps harness-incompatible connections visible but disabled so a saved endpoint is never silently missing", async () => {
  const chat = account({
    id: "local-chat", grantId: "local-chat-grant", companyId: "company", provider: "openai", method: "api_key",
    name: "Company-zorCN", ownership: "shared", ownerUserId: undefined, isDefault: false, status: "connected",
    routing: { kind: "local", protocol: "chat", baseUrl: "http://127.0.0.1:3002/v1", auth: "bearer", models: [{ id: "deepseek-flash" }] },
  });
  const responses = account({
    id: "local-responses", grantId: "local-responses-grant", companyId: "company", provider: "openai", method: "api_key",
    name: "Company zor-NIM", ownership: "shared", ownerUserId: undefined, isDefault: false, status: "connected",
    routing: { kind: "local", protocol: "responses", baseUrl: "http://127.0.0.1:3002/v1", auth: "bearer", models: [{ id: "z-ai/glm-5.3-flash" }] },
  });
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [chat, responses], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Hermi" adapterType="hermes_local" model="deepseek-flash"
      onChange={onChange} onClear={() => {}} />
  </QueryClientProvider>));
  await settle();
  expect(container.textContent).toContain("1 saved connection is not usable with this harness.");
  const trigger = container.querySelector('[role="combobox"][aria-label="Connection"]')!;
  flushSync(() => trigger.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true })));
  await settle();
  const option = (name: string) => [...document.querySelectorAll<HTMLElement>('[role="option"]')].find(node => node.textContent?.includes(name));
  const usable = option("Company-zorCN");
  const unsupported = option("Company zor-NIM");
  expect(usable, "chat-completions local endpoint should be offered").toBeDefined();
  expect(usable?.getAttribute("aria-disabled")).not.toBe("true");
  expect(unsupported, "responses local endpoint should stay listed").toBeDefined();
  expect(unsupported?.getAttribute("aria-disabled")).toBe("true");
  expect(unsupported?.textContent).toContain("Not usable with this harness");
});

it.each([
  ["pi_local", "openai/gpt-5", "openai"],
  ["opencode_local", "google/gemini-2.5-flash", "google"],
  ["opencode_local", "xai/grok-4", "xai"],
] as const)("infers the %s connect wizard provider from the model prefix and pins the API-key method", async (adapterType, model, provider) => {
  // Origin increment on the merged base: multi-provider harnesses steer the
  // wizard by model prefix and cannot use subscriptions (apiKeyOnlyHarness).
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Nova" adapterType={adapterType} model={model}
      onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  await click("Connect another account");
  await settle();
  expect(document.body.textContent).toContain("Provider sign-in");
  expect(credentialProps).toMatchObject({ provider, initialMethod: "api_key", fixedMethod: true });
});

it("judges gateway connections by resolved metadata, not the bare binding", async () => {
  // Compat duality: origin's selection helper on the bare binding flags a
  // false incompatible verdict for pi + gateway (bare model ids), while the
  // fork's resolved-requirement chain passes. The merged field keeps fork.
  const gateway = account({
    id: "gateway-conn", grantId: "gateway-grant", ownership: "shared", ownerUserId: undefined,
    provider: "openai", method: "api_key", name: "Company gateway", status: "connected", isDefault: false,
    routing: { kind: "local", protocol: "chat", baseUrl: "https://gw.example.test/v1", auth: "bearer", models: [{ id: "deepseek-flash" }] },
  });
  const value = { provider: "openai" as const, method: "api_key" as const, mode: "delegated" as const, connectionId: "gateway-conn", grantId: "gateway-grant" };
  expect(isAiConnectionCompatibleForSelection(value, "pi_local", "deepseek-flash")).toBe(false);
  expect(isAiConnectionCompatible(aiConnectionCompatRequirement([gateway], value, "owner"), "pi_local", "deepseek-flash")).toBe(true);
  mocks.list.mockResolvedValue({ currentUserId: "owner", connections: [gateway], canManageConnections: true });
  flushSync(() => root.render(<QueryClientProvider client={client}>
    <AiConnectionField companyId="company" agentId="agent" agentName="Pi" adapterType="pi_local" model="deepseek-flash"
      value={value} onChange={onChange} />
  </QueryClientProvider>));
  await settle();
  expect(container.textContent).not.toContain("does not support the current harness");
  expect(container.textContent).toContain("Company gateway");
});
