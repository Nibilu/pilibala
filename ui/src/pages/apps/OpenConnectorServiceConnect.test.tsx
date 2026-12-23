// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ToolConnection } from "@pilibalaai/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenConnectorServiceConnect } from "./OpenConnectorServiceConnect";

const {
  providerSetup,
  startOauth,
  connectionRequest,
  connectApiKey,
  connectCustomCredential,
  startPairing,
  pairingStatus,
  openWindow,
  connected,
  toast,
} = vi.hoisted(() => ({
  providerSetup: vi.fn(),
  startOauth: vi.fn(),
  connectionRequest: vi.fn(),
  connectApiKey: vi.fn(),
  connectCustomCredential: vi.fn(),
  startPairing: vi.fn(),
  pairingStatus: vi.fn(),
  openWindow: vi.fn(),
  connected: vi.fn(),
  toast: vi.fn(),
}));

vi.mock("@/api/tools", () => ({
  toolsApi: {
    openConnectorProviderSetup: providerSetup,
    startOpenConnectorOAuth: startOauth,
    openConnectorConnectionRequest: connectionRequest,
    connectOpenConnectorApiKey: connectApiKey,
    connectOpenConnectorCustomCredential: connectCustomCredential,
    startOpenConnectorWeixinPairing: startPairing,
    openConnectorWeixinPairingStatus: pairingStatus,
  },
}));
vi.mock("@/api/companies-query", () => ({ useAccountIdentity: () => ({ userId: "user", settled: true }) }));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ pushToast: toast }) }));
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ selectedCompanyId: "co-1" }) }));

const gateway = { id: "gw-1", status: "active", enabled: true } as unknown as ToolConnection;

async function clickButton(container: HTMLElement, label: string) {
  const button = [...container.querySelectorAll("button")].find(button => button.textContent?.includes(label));
  if (!button) throw new Error(`Could not find the "${label}" button`);
  await act(async () => button.click());
}

async function typeInto(container: HTMLElement, label: string, value: string) {
  const input = [...container.querySelectorAll("input")].find(input => input.labels?.[0]?.textContent?.includes(label));
  if (!input) throw new Error(`Could not find the "${label}" input`);
  // React's value tracker dedupes plain `.value` writes, so go through the native setter.
  const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

/** React 19 swallows jsdom's native submit-button activation, so dispatch the submit event like the browser would. */
async function submitForm(container: HTMLElement) {
  const form = container.querySelector("form");
  if (!form) throw new Error("Could not find the connect form");
  await act(async () => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
}

async function render(props: Partial<Parameters<typeof OpenConnectorServiceConnect>[0]> = {}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => root.render(
      <QueryClientProvider client={queries}>
        <OpenConnectorServiceConnect
          gateway={gateway} service="qq_mail" appName="QQ Mail"
          onConnected={connected} onClose={vi.fn()} {...props} />
      </QueryClientProvider>,
    ));
    // Let the setup query resolve and the component settle.
    for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  } catch (error) {
    act(() => root.unmount());
    queries.clear();
    throw error;
  }
  return { container, cleanup: () => { act(() => root.unmount()); queries.clear(); } };
}

async function settle(rounds = 4) {
  for (let i = 0; i < rounds; i += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("OpenConnectorServiceConnect", () => {
  it("renders the broker's key-type form, validates required fields, and posts the pasted code", async () => {
    providerSetup.mockResolvedValue({ service: "qq_mail", auth: [{ type: "api_key", fields: [{ key: "authorizationCode", label: "Authorization code", required: true, secret: true, description: "From QQ mail settings → Accounts" }] }] });
    connectApiKey.mockResolvedValue({ service: "qq_mail", status: "connected" });
    const { container, cleanup } = await render();
    try {
      expect(container.querySelector('[role="radiogroup"]')).toBeNull();
      expect(container.textContent).toContain("Authorization code");
      // The browser's native `required` validation blocks an empty submit; the
      // broker is the authority that rejects a wrong code.
      await typeInto(container, "Authorization code", "authcode-123");
      await submitForm(container);
      expect(connectApiKey).toHaveBeenCalledWith("gw-1", "qq_mail", { apiKey: "authcode-123" });
      expect(connected).toHaveBeenCalled();
      expect(toast).toHaveBeenCalledWith(expect.objectContaining({ tone: "success" }));
    } finally {
      cleanup();
    }
  });

  it("posts custom-credential values for webhook-style services", async () => {
    providerSetup.mockResolvedValue({ service: "wecom_bot", auth: [{ type: "custom_credential", label: "Group-bot webhook", fields: [{ key: "webhookUrl", label: "Webhook URL", required: true }] }] });
    connectCustomCredential.mockResolvedValue({ service: "wecom_bot", status: "connected" });
    const { container, cleanup } = await render({ service: "wecom_bot", appName: "WeCom bot" });
    try {
      await typeInto(container, "Webhook URL", "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x");
      await submitForm(container);
      expect(connectCustomCredential).toHaveBeenCalledWith("gw-1", "wecom_bot", { values: { webhookUrl: "https://qyapi.weixin.qq.com/cgi-bin/webhook/send?key=x" } });
      expect(connected).toHaveBeenCalled();
    } finally {
      cleanup();
    }
  });

  it("starts the provider OAuth popup and completes through connection-request polling", { timeout: 20_000 }, async () => {
    providerSetup.mockResolvedValue({ service: "github", auth: [{ type: "oauth2", clientFields: [], scopes: ["repo"], supportsScopeSelection: false }] });
    startOauth.mockResolvedValue({ authorizationUrl: "https://github.com/login/oauth/authorize?client_id=x", connectionRequestId: "req-12345678", expiresAt: "" });
    connectionRequest.mockResolvedValue({ id: "req-12345678", status: "connected" });
    vi.stubGlobal("open", openWindow);
    const { container, cleanup } = await render({ service: "github", appName: "GitHub" });
    try {
      await clickButton(container, "Continue to GitHub sign-in");
      expect(startOauth).toHaveBeenCalledWith("gw-1", "github", {});
      expect(openWindow).toHaveBeenCalledWith("https://github.com/login/oauth/authorize?client_id=x", "open-connector-oauth", expect.stringContaining("popup"));
      await settle();
      await vi.waitFor(() => expect(connected).toHaveBeenCalled(), { timeout: 5_000 });
      expect(container.textContent).not.toContain("Open GitHub sign-in");
    } finally {
      cleanup();
    }
  });

  it("offers a manual authorization link when the browser blocked the popup", async () => {
    providerSetup.mockResolvedValue({ service: "github", auth: [{ type: "oauth2", clientFields: [], scopes: [], supportsScopeSelection: false }] });
    startOauth.mockResolvedValue({ authorizationUrl: "https://github.com/login/oauth/authorize?client_id=x", connectionRequestId: "req-12345678", expiresAt: "" });
    connectionRequest.mockResolvedValue({ id: "req-12345678", status: "initiated" });
    vi.stubGlobal("open", openWindow.mockReturnValue(null));
    const { container, cleanup } = await render({ service: "github", appName: "GitHub" });
    try {
      await clickButton(container, "Continue to GitHub sign-in");
      await settle();
      const link = [...container.querySelectorAll("a")].find(a => a.textContent === "Open GitHub sign-in");
      expect(link?.href).toBe("https://github.com/login/oauth/authorize?client_id=x");
    } finally {
      cleanup();
    }
  });

  it("pairs a personal WeChat account by QR and reports the confirmed account", { timeout: 20_000 }, async () => {
    providerSetup.mockResolvedValue({ service: "weixin_bot", auth: [] });
    startPairing.mockResolvedValue({ status: "wait", pairingId: "pair-1", qrContent: "https://ilinkai.weixin.qq.com/qr/token" });
    pairingStatus.mockResolvedValueOnce({ status: "wait", pairingId: "pair-1", qrContent: "https://ilinkai.weixin.qq.com/qr/token" })
      .mockResolvedValue({ status: "confirmed", pairingId: "pair-1", accountId: "bot-42" });
    const { container, cleanup } = await render({ service: "weixin_bot", appName: "WeChat" });
    try {
      expect(container.querySelector('[role="tablist"]')?.textContent).toContain("Scan a QR code");
      await clickButton(container, "Show WeChat QR code");
      await settle();
      expect(startPairing).toHaveBeenCalledWith("gw-1");
      await vi.waitFor(() => expect(container.querySelector('[data-testid="weixin-pairing-qr"]')).not.toBeNull(), { timeout: 5_000 });
      await settle();
      await vi.waitFor(() => expect(connected).toHaveBeenCalled(), { timeout: 5_000 });
      expect(container.textContent).not.toContain("bot-secret");
    } finally {
      cleanup();
    }
  });

  it("refuses to authorize while the broker gateway is not active and offers the resume link", async () => {
    const { container, cleanup } = await render({
      gateway: { id: "gw-1", status: "draft", enabled: true } as unknown as ToolConnection,
      resumeHref: "/apps/connect?source=open-connector",
    });
    try {
      expect(container.querySelector('[role="alert"]')?.textContent).toContain("not active");
      expect(providerSetup).not.toHaveBeenCalled();
      const link = container.querySelector("a");
      expect(link?.getAttribute("href")).toBe("/apps/connect?source=open-connector");
    } finally {
      cleanup();
    }
  });
});
