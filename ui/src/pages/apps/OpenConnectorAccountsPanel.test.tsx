// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ToolConnection } from "@pilibalaai/shared";
import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenConnectorAccountsPanel } from "./AggregatorConnectDialog";

const {
  connections,
  disconnectConnection,
  providerSetup,
  boardAccess,
  toast,
  userToken,
} = vi.hoisted(() => ({
  connections: vi.fn(),
  disconnectConnection: vi.fn(),
  providerSetup: vi.fn(),
  boardAccess: vi.fn(),
  toast: vi.fn(),
  userToken: vi.fn(),
}));

vi.mock("@/api/tools", () => ({
  toolsApi: {
    openConnectorConnections: connections,
    disconnectOpenConnectorConnection: disconnectConnection,
    openConnectorProviderSetup: providerSetup,
    startOpenConnectorOAuth: vi.fn(),
    openConnectorConnectionRequest: vi.fn(),
    connectOpenConnectorApiKey: vi.fn(),
    connectOpenConnectorCustomCredential: vi.fn(),
    startOpenConnectorWeixinPairing: vi.fn(),
    openConnectorWeixinPairingStatus: vi.fn(),
    getConnectorBrokerUserToken: userToken,
  },
}));
vi.mock("@/api/access", () => ({ accessApi: { getCurrentBoardAccess: boardAccess } }));
vi.mock("@/api/companies-query", () => ({ useAccountIdentity: () => ({ userId: "user", settled: true }) }));
vi.mock("@/context/ToastContext", () => ({ useToast: () => ({ pushToast: toast }) }));
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ selectedCompanyId: "co-1" }) }));

const gateway = { id: "gw-1", status: "active", enabled: true } as unknown as ToolConnection;

async function render(props: Partial<Parameters<typeof OpenConnectorAccountsPanel>[0]> = {}) {
  const container = document.createElement("div");
  const root = createRoot(container);
  const queries = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  try {
    await act(async () => root.render(
      <QueryClientProvider client={queries}>
        <OpenConnectorAccountsPanel
          gateway={gateway} service="gmail" appName="Gmail"
          onConnected={vi.fn()} onClose={vi.fn()} {...props} />
      </QueryClientProvider>,
    ));
    for (let i = 0; i < 5; i += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
  } catch (error) {
    act(() => root.unmount());
    queries.clear();
    throw error;
  }
  return { container, cleanup: () => { act(() => root.unmount()); queries.clear(); } };
}

/**
 * G10 §7.6 baseline: the open-connector binding page keeps every §4.1 checklist
 * element. The Storybook catalog stays API-free by repo convention and this page
 * is broker-backed, so the checklist is baselined as an automated element test on
 * the production component instead of a story snapshot.
 */
describe("OpenConnectorAccountsPanel — requirements §4.1 binding-page checklist", () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it("shows the account selector, binder identity and per-user disconnect, with no manual confirm step", async () => {
    connections.mockResolvedValue([
      { id: "app-mine", service: "gmail", status: "connected", displayName: "very@gmail.com", boundByUserId: "user" },
      { id: "app-other", service: "gmail", status: "connected", displayName: "hylo@gmail.com", boundByUserId: "someone-else" },
    ]);
    boardAccess.mockResolvedValue({ isInstanceAdmin: false, memberships: [] });
    const { container, cleanup } = await render();
    try {
      // §4.1-1: account selector listing existing accounts + "Connect a new account…".
      const selector = container.querySelector<HTMLSelectElement>("select#open-connector-service-account");
      expect(selector).not.toBeNull();
      const options = [...selector!.options].map((option) => option.textContent);
      expect(options[0]).toContain("very@gmail.com");
      expect(options.some((text) => text?.includes("Connect a new account…"))).toBe(true);
      // G3: binder identity is shown for the selected account; own binding is
      // disconnectable (G9) without admin rights.
      expect(container.textContent).toContain("bound by you");
      expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Disconnect")).toBe(true);
      // Selecting the other member's account shows their binder line and hides Disconnect.
      await act(async () => {
        selector!.value = "app-other";
        selector!.dispatchEvent(new Event("change", { bubbles: true }));
      });
      for (let i = 0; i < 3; i += 1) await act(async () => { await new Promise(resolve => setTimeout(resolve, 10)); });
      expect(container.textContent).toContain("bound by another member");
      expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Disconnect")).toBe(false);
      // §4.1-8: no "I've connected it" manual confirmation exists anywhere.
      expect(container.textContent).not.toContain("I've connected");
      // §4.1-3: no vendor-direct fallback like Composio's Buffer link.
      expect(container.textContent).not.toContain("Connect directly to");
    } finally {
      cleanup();
    }
  });

  it("keeps the paste-and-validate form for new accounts, with masked secrets and Back/Cancel", async () => {
    connections.mockResolvedValue([]);
    boardAccess.mockResolvedValue({ isInstanceAdmin: false, memberships: [] });
    providerSetup.mockResolvedValue({ service: "gmail", auth: [{ type: "api_key", fields: [{ key: "authorizationCode", label: "Authorization code", required: true, secret: true }] }] });
    const { container, cleanup } = await render();
    try {
      // §4.3-2.1: with no accounts yet, the binding page is the credential form itself.
      expect(container.textContent).toContain("No Gmail accounts are bound on the broker yet.");
      const secret = [...container.querySelectorAll("input")].find((input) => input.labels?.[0]?.textContent?.includes("Authorization code"));
      // §4.2: secret inputs stay masked.
      expect(secret?.getAttribute("type")).toBe("password");
      // §4.1-9: Back/Cancel affordance is present.
      expect([...container.querySelectorAll("button")].some((button) => button.textContent === "Cancel")).toBe(true);
    } finally {
      cleanup();
    }
  });

  it("shows the member's personal OpenConnector key state next to the shared gateway accounts", async () => {
    connections.mockResolvedValue([
      { id: "app-mine", service: "gmail", status: "connected", displayName: "very@gmail.com", boundByUserId: "user" },
    ]);
    boardAccess.mockResolvedValue({ isInstanceAdmin: false, memberships: [] });
    userToken.mockResolvedValue({ userToken: {
      companyId: "co-1", userId: "user", state: "enrolled", scope: "pilibala-co-1-u-user",
      tokenId: "t-1", secretId: "s-1", lastError: null, failureCount: 0,
      nextAttemptAt: null, lastEnrolledAt: "2026-12-29T00:00:00.000Z", lastRotationAt: null,
    } });
    const { container, cleanup } = await render();
    try {
      expect(container.textContent).toContain("Your OpenConnector key is active");
    } finally {
      cleanup();
    }
    // A member whose personal key has not minted yet sees the waiting state,
    // not the admin's shared gateway credential presented as their own.
    userToken.mockResolvedValue({ userToken: {
      companyId: "co-1", userId: "user", state: "waiting_credentials", scope: null,
      tokenId: null, secretId: null, lastError: null, failureCount: 0,
      nextAttemptAt: null, lastEnrolledAt: null, lastRotationAt: null,
    } });
    const waiting = await render();
    try {
      expect(waiting.container.textContent).toContain("Your OpenConnector key is waiting for the broker administrator");
    } finally {
      waiting.cleanup();
    }
  });

  it("surfaces listing failures through a role=alert", async () => {
    connections.mockRejectedValue(new Error("broker unreachable"));
    boardAccess.mockResolvedValue({ isInstanceAdmin: false, memberships: [] });
    providerSetup.mockResolvedValue({ service: "gmail", auth: [] });
    const { container, cleanup } = await render();
    try {
      // §4.1-2: error prompts use role=alert.
      const alert = container.querySelector('[role="alert"]');
      expect(alert?.textContent).toContain("broker unreachable");
    } finally {
      cleanup();
    }
  });
});
