// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ToolConnection } from "@pilibalaai/shared";
import { accessApi } from "@/api/access";
import { toolsApi } from "@/api/tools";
import { AggregatorAppManager } from "./AggregatorAppManager";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const fixtures = vi.hoisted(() => ({ isInstanceAdmin: false }));

vi.mock("@/api/tools", () => ({
  toolsApi: {
    listAggregatorApps: vi.fn(async () => ({
      provider: "open-connector",
      discovery: { availability: "available" },
      sync: { status: "idle", coverage: "visible_accounts", error: null, checkedAt: new Date().toISOString() },
      apps: [{
        connectionId: "conn-broker-1",
        toolkit: "gmail",
        status: "connected",
        checkedAt: new Date().toISOString(),
        errorAt: null,
        freshness: "fresh",
        appSlug: "open-connector:conn-broker-1:gmail",
        appName: "Gmail",
        accounts: [{
          id: "app-1", alias: "Work inbox", status: "ACTIVE", isDefault: true,
          boundByUserId: "user-1", boundByLabel: "Very",
        }],
      }],
    })),
    refreshAggregatorApps: vi.fn(),
    openConnectorServiceOwnership: vi.fn(async () => ({ serviceOwnership: {}, default: "per_user" })),
    setOpenConnectorServiceOwnership: vi.fn(async (_connectionId: string, _service: string, ownership: string) => ({
      serviceOwnership: { gmail: ownership }, default: "per_user",
    })),
  },
}));

vi.mock("@/api/companies-query", () => ({
  useAccountIdentity: () => ({ userId: "user-1", settled: true }),
}));

vi.mock("@/api/access", () => ({
  accessApi: {
    getCurrentBoardAccess: vi.fn(async () => ({
      user: null,
      userId: "user-1",
      isInstanceAdmin: fixtures.isInstanceAdmin,
      companyIds: ["company-1"],
      memberships: [{ companyId: "company-1", membershipRole: "member", status: "active" }],
      source: "test",
      keyId: null,
    })),
  },
}));

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", issuePrefix: "PAP" },
  }),
}));

function gateway(): ToolConnection {
  return {
    id: "conn-broker-1",
    companyId: "company-1",
    name: "OpenConnector Broker",
    transport: "mcp_remote",
    authKind: "api_key",
    status: "active",
    enabled: true,
    healthStatus: "ok",
    connectionPurpose: "tool",
    credentialPolicy: "organization",
    config: { sourceTemplateKey: "open-connector", url: "https://broker.example/mcp" },
  } as unknown as ToolConnection;
}

/** The app slug mirrors the manager's open-connector form: `open-connector:<connectionId>:<service>`. */
const gmailApp = {
  slug: "open-connector:conn-broker-1:gmail",
  name: "Gmail",
  aliases: [],
  routes: [{ provider: "open-connector" as const, toolkit: "gmail", logoUrl: "", docsUrl: "" }],
};

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  fixtures.isInstanceAdmin = false;
  host = document.createElement("div");
  document.body.appendChild(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  document.querySelectorAll("[data-radix-portal], [role='dialog']").forEach(node => node.remove());
  vi.clearAllMocks();
});

async function renderManager() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root = createRoot(host);
    root.render(
      <QueryClientProvider client={client}>
        <BrowserRouter>
          <AggregatorAppManager app={gmailApp} connections={[gateway()]} onClose={() => {}} />
        </BrowserRouter>
      </QueryClientProvider>,
    );
  });
}

function ownershipSelect(): HTMLSelectElement {
  return document.querySelector("#broker-service-ownership") as HTMLSelectElement;
}

describe("AggregatorAppManager service ownership control (G2)", () => {
  it("shows the admin-only ownership control keyed by the bare broker service and saves changes", async () => {
    fixtures.isInstanceAdmin = true;
    await renderManager();
    await vi.waitFor(() => expect(ownershipSelect()).toBeTruthy());
    // The prefixed app slug must not leak into the service-keyed ownership read.
    expect(toolsApi.openConnectorServiceOwnership).toHaveBeenCalledWith("conn-broker-1");
    expect(ownershipSelect().value).toBe("per_user");
    expect(document.querySelector("[role='dialog']")!.textContent).toContain("re-connects");

    await act(async () => {
      ownershipSelect().value = "shared";
      ownershipSelect().dispatchEvent(new Event("change", { bubbles: true }));
    });
    await vi.waitFor(() => expect(toolsApi.setOpenConnectorServiceOwnership).toHaveBeenCalledWith("conn-broker-1", "gmail", "shared"));
    // The saved marking sticks without refetching.
    expect(ownershipSelect().value).toBe("shared");
  });

  it("hides the control from non-admin members and never asks the API", async () => {
    await renderManager();
    await vi.waitFor(() => expect(document.querySelector("[role='dialog']")!.textContent).toContain("Work inbox"));
    expect(ownershipSelect()).toBeNull();
    expect(toolsApi.openConnectorServiceOwnership).not.toHaveBeenCalled();
    expect(accessApi.getCurrentBoardAccess).toHaveBeenCalled();
  });
});
