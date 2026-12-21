// @vitest-environment jsdom
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { BrowserRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getConnectableAppDefinition, type ToolConnection } from "@pilibalaai/shared";
import { BreadcrumbProvider } from "@/context/BreadcrumbContext";
import { ToastProvider } from "@/context/ToastContext";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Browse } from "./Browse";
import { CATALOG_SOURCES } from "./CatalogSourceFilters";

vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);

const fixtures = vi.hoisted(() => ({
  gallery: [] as NonNullable<ReturnType<typeof getConnectableAppDefinition>>[],
}));

vi.mock("@/context/CompanyContext", () => ({
  useCompany: () => ({
    selectedCompanyId: "company-1",
    selectedCompany: { id: "company-1", issuePrefix: "PAP" },
  }),
}));

vi.mock("@/hooks/useCloudInstance", () => ({
  useCloudInstance: () => ({ managed: true }),
}));

vi.mock("@/hooks/useChatConnectorsEnabled", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@/hooks/useChatConnectorsEnabled")>();
  return { ...actual, useChatConnectorsEnabled: () => ({ enabled: false }) };
});

vi.mock("@/hooks/useMemoryConnectorsEnabled", () => ({
  useMemoryConnectorsEnabled: () => ({ enabled: false }),
}));

vi.mock("@/hooks/useConnectorAvailability", () => ({
  useConnectorAvailability: () => ({ enabled: () => true }),
}));

vi.mock("@/api/companies-query", () => ({
  useAccountIdentity: () => ({ userId: "user-1", settled: true }),
}));

vi.mock("./AssistantConnection", () => ({
  AssistantConnectionTile: () => null,
  useAssistantConnections: () => ({ loaded: true, rows: [] }),
}));

vi.mock("@/hooks/useTailscaleConnections", () => ({
  useTailscaleConnections: () => ({ canManage: false, data: [] }),
}));

vi.mock("@/api/tools", () => ({
  toolsApi: {
    listGallery: vi.fn(async () => ({ apps: fixtures.gallery })),
    listApplications: vi.fn(async () => ({ applications: [] })),
    listConnections: vi.fn(async () => ({ connections: [] as ToolConnection[] })),
    listAggregatorApps: vi.fn(async () => ({
      apps: [],
      discovery: { availability: "unavailable" },
      sync: { status: "idle" },
    })),
    syncAggregatorApps: vi.fn(async () => ({
      apps: [],
      discovery: { availability: "unavailable" },
      sync: { status: "idle" },
    })),
  },
}));

vi.mock("@/api/chatEndpoints", () => ({
  chatEndpointsApi: { list: vi.fn(async () => []) },
}));

vi.mock("@/api/agents", () => ({
  agentsApi: { list: vi.fn(async () => []) },
}));

vi.mock("@/api/access", () => ({
  accessApi: { listUserDirectory: vi.fn(async () => ({ users: [] })) },
}));

vi.mock("@/api/mcpSkills", () => ({
  mcpSkillsApi: { list: vi.fn(async () => []) },
}));

vi.mock("@/api/companySkills", () => ({
  companySkillsApi: {
    catalogList: vi.fn(async () => []),
    list: vi.fn(async () => []),
    installCatalog: vi.fn(),
  },
}));

let host: HTMLDivElement;
let root: Root;

beforeEach(() => {
  fixtures.gallery = [getConnectableAppDefinition("slack")!, getConnectableAppDefinition("open-connector")!];
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => {
    root.unmount();
  });
  host.remove();
  document.body.innerHTML = "";
  window.history.replaceState({}, "", "/");
  vi.resetAllMocks();
});

async function renderBrowseAt(url: string) {
  window.history.replaceState({}, "", url);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await act(async () => {
    root.render(
      <QueryClientProvider client={client}>
        <ToastProvider>
          <BreadcrumbProvider>
            <TooltipProvider>
              <BrowserRouter>
                <Routes>
                  <Route path="/:companyPrefix/apps" element={<Browse />} />
                </Routes>
              </BrowserRouter>
            </TooltipProvider>
          </BreadcrumbProvider>
        </ToastProvider>
      </QueryClientProvider>,
    );
  });
}

function visibleTileSlugs(): string[] {
  return [...host.querySelectorAll("[data-app-slug]")]
    .map((tile) => tile.getAttribute("data-app-slug"))
    .filter((slug): slug is string => Boolean(slug));
}

describe("Browse Pilibala source filter", () => {
  it("orders the Pilibala filter between All and Composio", () => {
    expect(CATALOG_SOURCES.slice(0, 3)).toEqual(["all", "pilibala", "composio"]);
  });

  it("lists the broker's curated services when the Pilibala filter is active", async () => {
    await renderBrowseAt("/PAP/apps?source=pilibala");

    await vi.waitFor(() => {
      const slugs = visibleTileSlugs();
      expect(slugs).toContain("open-connector");
      expect(slugs).toContain("qq-mail");
      expect(slugs).toContain("dingtalk-bot");
      expect(slugs).not.toContain("slack");
    });
  });

  it("keeps the whole catalog visible under All", async () => {
    await renderBrowseAt("/PAP/apps");

    await vi.waitFor(() => {
      const slugs = visibleTileSlugs();
      expect(slugs).toContain("open-connector");
      expect(slugs.length).toBeGreaterThan(2);
    });
  });

  it("excludes the broker entry under another source filter", async () => {
    await renderBrowseAt("/PAP/apps?source=arcade");

    await vi.waitFor(() => {
      expect(visibleTileSlugs()).not.toContain("open-connector");
    });
  });
});
