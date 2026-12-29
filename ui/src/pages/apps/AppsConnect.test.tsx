// @vitest-environment jsdom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getConnectableAppDefinition } from "@pilibalaai/shared";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toolsApi } from "@/api/tools";
import { AppsConnect } from "./AppsConnect";

const mocks = vi.hoisted(() => ({
  navigate: vi.fn(),
  searchParams: new URLSearchParams(),
  params: {} as { appKey?: string },
}));

vi.mock("@/lib/router", () => ({
  useNavigate: () => mocks.navigate,
  useParams: () => mocks.params,
  useSearchParams: () => [mocks.searchParams, vi.fn()] as const,
}));

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({ selectedCompanyId: "company-1" }),
}));

vi.mock("@/context/BreadcrumbContext", () => ({
  useBreadcrumbs: () => ({ setBreadcrumbs: vi.fn() }),
}));

vi.mock("@/context/ToastContext", () => ({
  useToast: () => ({ pushToast: vi.fn() }),
}));

vi.mock("@/api/ai-connections", () => ({
  aiConnectionsApi: {
    list: vi.fn().mockResolvedValue({ connections: [], canManageConnections: true }),
    loginSetup: vi.fn(),
    startLocalLogin: vi.fn().mockResolvedValue({
      attemptId: "attempt-1",
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=antigravity-state",
    }),
    checkLocalLogin: vi.fn().mockResolvedValue({
      status: "sign_in_required",
      authorizationUrl: "https://accounts.google.com/o/oauth2/v2/auth?state=antigravity-state",
    }),
    cancelLocalLogin: vi.fn().mockResolvedValue({ ok: true }),
  },
}));

vi.mock("@/api/agents", () => ({
  agentsApi: {
    list: vi.fn().mockResolvedValue([]),
    getAdapterAuthSignal: vi.fn().mockResolvedValue({ status: "missing" }),
  },
}));

vi.mock("@/api/environments", () => ({
  environmentsApi: {
    list: vi.fn().mockResolvedValue([]),
    capabilities: vi.fn().mockResolvedValue({ environments: {} }),
  },
}));

vi.mock("@/api/instanceSettings", () => ({
  instanceSettingsApi: {
    get: vi.fn().mockResolvedValue({}),
    getExperimental: vi.fn().mockResolvedValue({}),
    getGeneral: vi.fn().mockResolvedValue({ executionMode: "standard" }),
  },
}));

vi.mock("@/api/health", () => ({
  healthApi: {
    get: vi.fn().mockResolvedValue({
      status: "ok",
      deploymentMode: "authenticated",
      deploymentExposure: "public",
      localAiLoginSupported: false,
      hostedGoogleAiLoginSupported: true,
    }),
  },
}));

vi.mock("@/api/tools", () => ({
  toolsApi: {
    listGallery: vi.fn().mockResolvedValue({ apps: [] }),
    listConnections: vi.fn().mockResolvedValue({ connections: [] }),
    getConnectorBrokerUserToken: vi.fn().mockResolvedValue({
      userToken: {
        companyId: "company-1",
        userId: "user-1",
        state: "enrolled",
        scope: "pilibala-company-u-user-1",
        tokenId: "token-1",
        secretId: "secret-1",
        lastError: null,
        failureCount: 0,
        nextAttemptAt: null,
        lastEnrolledAt: "2026-12-29T00:00:00.000Z",
        lastRotationAt: null,
      },
    }),
  },
}));

vi.mock("@/components/new-agent/useSavedProviderKeys", () => ({
  useSavedProviderKeys: () => ({
    options: [],
    subscriptions: [],
    loading: false,
    storedLogin: { data: undefined, isPending: false, isError: false },
  }),
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  mocks.params = {};
  mocks.searchParams = new URLSearchParams();
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(() => {
  flushSync(() => root.unmount());
  host.remove();
});

function renderAppsConnect() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  flushSync(() => {
    root.render(
      <QueryClientProvider client={client}>
        <AppsConnect />
      </QueryClientProvider>,
    );
  });
}

describe("AppsConnect Antigravity routing and branding", () => {
  it.each(["google", "google-ai"])("redirects legacy source=%s links to source=antigravity while preserving query params", async (legacySource) => {
    mocks.searchParams = new URLSearchParams({ source: legacySource, reconnect: "conn-123" });
    renderAppsConnect();
    await vi.waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledWith(
        "/apps/connect?source=antigravity&reconnect=conn-123",
        { replace: true },
      );
    });
  });

  it("renders Connect Antigravity with the Antigravity logo and hosted sign-in prompt for source=antigravity", async () => {
    mocks.searchParams = new URLSearchParams({ source: "antigravity" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(host.querySelector("h2")?.textContent).toBe("Connect Antigravity");
    });
    await vi.waitFor(() => {
      expect(host.querySelector('input[aria-label="Antigravity authorization code or callback URL"]')).not.toBeNull();
    });
    expect(host.querySelector('img[src="/brands/apps/antigravity.svg"]')).not.toBeNull();
    expect(host.textContent).toContain("Sign in to Antigravity");
    expect(host.textContent).not.toContain("Connect Google");
    const primarySignIn = Array.from(host.querySelectorAll("button")).find(
      (button) => button.textContent?.trim() === "Sign in to Antigravity",
    ) as HTMLButtonElement | undefined;
    expect(primarySignIn).toBeDefined();
    expect(primarySignIn!.disabled).toBe(false);
  });

  it("omits the agent instructions editor on the connection setup page for apps with an instruction template", async () => {
    // The fork's connector catalog has no `buffer` entry (upstream added it in
    // 4d27f693); `spreadjam` is the catalog's equivalent remote-MCP app with
    // the same mcp-oauth/mcp-api-key methods and a standing instruction template.
    const app = getConnectableAppDefinition("spreadjam")!;
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({
      apps: [app],
      capabilities: {
        canCreateOrganizationGrant: true,
        canSetCompanyInstall: true,
      },
    } as never);
    mocks.searchParams = new URLSearchParams({ source: "spreadjam" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("Connect SpreadJam");
      expect(host.textContent).toContain("Continue to sign in");
    });
    expect(host.querySelector('section[aria-label="Agent instructions"]')).toBeNull();
    expect(host.textContent).not.toContain("Tell agents to use SpreadJam");
  });

  it("reuses an auto-enrolled OpenConnector gateway marked in transport config", async () => {
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({ apps: [] } as never);
    vi.mocked(toolsApi.listConnections).mockResolvedValueOnce({ connections: [{
      id: "broker-1",
      transport: "mcp_remote",
      status: "active",
      enabled: true,
      config: {},
      transportConfig: { sourceTemplateKey: "open-connector" },
    }] } as never);
    mocks.searchParams = new URLSearchParams({ source: "open-connector", targetToolkit: "gmail" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledWith("/apps?source=open-connector&targetToolkit=gmail", { replace: true });
    });
  });

  it("does not expose the runtime token form while first enrollment is pending", async () => {
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({ apps: [] } as never);
    vi.mocked(toolsApi.listConnections).mockResolvedValueOnce({ connections: [] } as never);
    mocks.searchParams = new URLSearchParams({ source: "open-connector", targetToolkit: "gmail" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("Preparing the OpenConnector connection");
      expect(host.textContent).toContain("do not need to find or paste a runtime token");
      expect(host.querySelector('input[placeholder="oct_…"]')).toBeNull();
    });
  });

  it("uses automatic enrollment for the direct OpenConnector entry too", async () => {
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({ apps: [] } as never);
    vi.mocked(toolsApi.listConnections).mockResolvedValueOnce({ connections: [] } as never);
    mocks.searchParams = new URLSearchParams({ source: "open-connector" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(host.textContent).toContain("Preparing the OpenConnector connection");
      expect(host.querySelector('input[placeholder="oct_…"]')).toBeNull();
    });
  });

  it("waits for the member's personal OpenConnector key before leaving the connect page", async () => {
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({ apps: [] } as never);
    vi.mocked(toolsApi.listConnections).mockResolvedValue({ connections: [{
      id: "broker-1", transport: "mcp_remote", status: "active", enabled: true,
      transportConfig: { sourceTemplateKey: "open-connector" },
    }] } as never);
    vi.mocked(toolsApi.getConnectorBrokerUserToken)
      .mockResolvedValueOnce({ userToken: {
        companyId: "company-1", userId: "user-1", state: "waiting_credentials", scope: null,
        tokenId: null, secretId: null, lastError: null, failureCount: 0,
        nextAttemptAt: null, lastEnrolledAt: null, lastRotationAt: null,
      } } as never)
      .mockResolvedValue({ userToken: {
        companyId: "company-1", userId: "user-1", state: "enrolled", scope: "pilibala-company-u-user-1",
        tokenId: "token-1", secretId: "secret-1", lastError: null, failureCount: 0,
        nextAttemptAt: null, lastEnrolledAt: "2026-12-29T00:00:00.000Z", lastRotationAt: null,
      } } as never);
    mocks.searchParams = new URLSearchParams({ source: "open-connector", targetToolkit: "gmail" });
    renderAppsConnect();

    // The company gateway is already saved, but the member's own key is still
    // minting: the page says so instead of showing the admin's shared gateway
    // credential as if it were the member's, and navigates only once enrolled.
    await vi.waitFor(() => {
      expect(host.textContent).toContain("generating your personal OpenConnector key");
    });
    expect(mocks.navigate).not.toHaveBeenCalled();
    await vi.waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledWith("/apps?source=open-connector&targetToolkit=gmail", { replace: true });
    }, { timeout: 2500 });
  });

  it("opens the direct entry when background enrollment finishes after the first read", async () => {
    vi.mocked(toolsApi.listGallery).mockResolvedValueOnce({ apps: [] } as never);
    vi.mocked(toolsApi.listConnections)
      .mockResolvedValueOnce({ connections: [] } as never)
      .mockResolvedValue({ connections: [{
        id: "broker-1", transport: "mcp_remote", status: "active", enabled: true,
        transportConfig: { sourceTemplateKey: "open-connector" },
      }] } as never);
    mocks.searchParams = new URLSearchParams({ source: "open-connector" });
    renderAppsConnect();

    await vi.waitFor(() => {
      expect(mocks.navigate).toHaveBeenCalledWith("/apps", { replace: true });
    }, { timeout: 2500 });
  });

  it("offers a retry after enrollment keeps preparing", async () => {
    vi.useFakeTimers();
    try {
      vi.mocked(toolsApi.listGallery).mockResolvedValue({ apps: [] } as never);
      vi.mocked(toolsApi.listConnections).mockResolvedValue({ connections: [] } as never);
      mocks.searchParams = new URLSearchParams({ source: "open-connector" });
      renderAppsConnect();

      await vi.waitFor(() => expect(host.textContent).toContain("Preparing the OpenConnector connection"));
      await vi.runOnlyPendingTimersAsync();
      expect(host.textContent).toContain("OpenConnector is still preparing");
      expect(host.textContent).toContain("Ask an administrator to complete the OpenConnector configuration");

      const retry = Array.from(host.querySelectorAll("button")).find(button => button.textContent?.trim() === "Try again");
      expect(retry).toBeDefined();
      const listConnectionsMock = vi.mocked(toolsApi.listConnections) as unknown as { mock: { calls: unknown[][] } };
      const callsBeforeRetry = listConnectionsMock.mock.calls.length;
      retry!.click();
      await vi.waitFor(() => expect(host.textContent).toContain("Preparing the OpenConnector connection"));
      expect(listConnectionsMock.mock.calls.length).toBeGreaterThan(callsBeforeRetry);
    } finally {
      vi.useRealTimers();
    }
  });
});
