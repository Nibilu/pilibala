// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatConversation, ChatEndpoint } from "@/api/chatEndpoints";
import { AgentChatChannelsGroup, aggregateChannelThreads } from "./AgentChatChannelsGroup";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const chatEndpointsApi = vi.hoisted(() => ({
  list: vi.fn<() => Promise<ChatEndpoint[]>>(),
  listConversations: vi.fn<(endpointId: string) => Promise<ChatConversation[]>>(),
}));

vi.mock("@/api/chatEndpoints", () => ({ chatEndpointsApi }));

vi.mock("@/hooks/useChatConnectorsEnabled", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/hooks/useChatConnectorsEnabled")>()),
  useChatConnectorsEnabled: () => ({ enabled: true, loaded: true }),
}));

vi.mock("@/context/SidebarContext", () => ({
  useSidebar: () => ({ isMobile: false, sidebarOpen: false, setSidebarOpen: vi.fn(), toggleSidebar: vi.fn() }),
}));

// The app router's NavLink is company-prefixed and needs CompanyProvider; the
// group's own hrefs are what these tests assert.
vi.mock("@/lib/router", async () => (
  await vi.importActual<typeof import("react-router-dom")>("react-router-dom")
));

const COMPANY_ID = "company-1";

function endpoint(overrides: Partial<ChatEndpoint>): ChatEndpoint {
  return {
    id: "ep-1",
    companyId: COMPANY_ID,
    provider: "slack",
    status: "active",
    assignedAgentId: "agent-1",
    assignedAgentName: "Chief of Staff",
    allowUnlinkedPeople: false,
    ...overrides,
  } as ChatEndpoint;
}

function conversation(overrides: Partial<ChatConversation>): ChatConversation {
  return {
    id: "c1",
    externalLabel: "#general",
    issueId: "iss-1",
    issueIdentifier: "PAP-1",
    issueTitle: "Fix the login flow",
    state: "active",
    updatedAt: "2026-12-17T10:00:00Z",
    ...overrides,
  } as ChatConversation;
}

let container: HTMLElement;
let root: Root;

beforeEach(() => {
  vi.clearAllMocks();
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});

afterEach(() => {
  act(() => root.unmount());
  container.remove();
});

function renderGroup(companyId: string | null = COMPANY_ID) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  act(() => {
    root.render(
      <QueryClientProvider client={client}>
        <MemoryRouter>
          <AgentChatChannelsGroup companyId={companyId} />
        </MemoryRouter>
      </QueryClientProvider>,
    );
  });
  return act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  });
}

describe("aggregateChannelThreads", () => {
  it("keeps only bound threads, newest activity first, bounded to 20", () => {
    const endpoints = [endpoint({ id: "ep-1", provider: "slack" }), endpoint({ id: "ep-2", provider: "telegram" })];
    const conversationsByEndpoint = [
      [
        conversation({ id: "old", issueId: "iss-1", updatedAt: "2026-12-16T09:00:00Z" }),
        conversation({ id: "new", issueId: "iss-2", updatedAt: "2026-12-17T09:00:00Z" }),
        conversation({ id: "unbound", issueId: null, updatedAt: "2026-12-17T12:00:00Z" }),
      ],
      [conversation({ id: "middle", issueId: "iss-3", updatedAt: "2026-12-17T08:00:00Z" })],
    ];
    const threads = aggregateChannelThreads(endpoints, conversationsByEndpoint);
    expect(threads.map((thread) => thread.key)).toEqual(["ep-1:new", "ep-2:middle", "ep-1:old"]);
  });

  it("caps the rows at 20 with the oldest dropped", () => {
    const endpoints = [endpoint({})];
    const conversationsByEndpoint = [
      Array.from({ length: 25 }, (_, index) =>
        conversation({ id: `c${index}`, issueId: `iss-${index}`, updatedAt: new Date(Date.UTC(2026, 11, 17, index)).toISOString() })),
    ];
    const threads = aggregateChannelThreads(endpoints, conversationsByEndpoint);
    expect(threads).toHaveLength(20);
    expect(threads[0]!.conversation.id).toBe("c24");
    expect(threads[19]!.conversation.id).toBe("c5");
  });
});

describe("AgentChatChannelsGroup", () => {
  it("lists bound threads with their channel badge and opens the task thread", async () => {
    chatEndpointsApi.list.mockResolvedValue([
      endpoint({ id: "ep-1", provider: "slack" }),
      endpoint({ id: "ep-2", provider: "telegram" }),
      endpoint({ id: "ep-3", provider: "github", status: "archived" }),
    ]);
    chatEndpointsApi.listConversations.mockImplementation(async (endpointId: string) => {
      if (endpointId === "ep-1") {
        return [
          conversation({ id: "general", externalLabel: "#general", issueIdentifier: "PAP-1", updatedAt: "2026-12-17T10:00:00Z" }),
          conversation({ id: "dm", externalLabel: "#dm-riley", issueId: null, issueIdentifier: null, issueTitle: null, updatedAt: "2026-12-17T11:00:00Z" }),
        ];
      }
      if (endpointId === "ep-2") {
        return [conversation({ id: "tg", externalLabel: "Amber’s group", issueIdentifier: "PAP-2", issueTitle: "Ship the release", state: "completed", updatedAt: "2026-12-17T09:00:00Z" })];
      }
      return [];
    });
    await renderGroup();
    const group = container.querySelector('section[aria-label="Channels"]');
    expect(group).not.toBeNull();
    const rows = [...group!.querySelectorAll("a")];
    // Newest activity first; the unbound direct message is not a task thread.
    expect(rows.map((row) => row.getAttribute("href"))).toEqual(["/issues/PAP-1", "/issues/PAP-2"]);
    expect(group!.textContent).toContain("#general");
    expect(group!.textContent).toContain("PAP-1 Fix the login flow");
    expect(group!.textContent).not.toContain("#dm-riley");
    expect(group!.textContent).toContain("Completed");
    expect(group!.textContent).toContain("Slack");
    expect(group!.textContent).toContain("Telegram");
    expect(group!.textContent).not.toContain("more in Apps");
  });

  it("renders nothing while loading or when no bound threads exist", async () => {
    chatEndpointsApi.list.mockResolvedValue([endpoint({})]);
    chatEndpointsApi.listConversations.mockResolvedValue([
      conversation({ id: "dm", issueId: null, issueIdentifier: null, issueTitle: null }),
    ]);
    await renderGroup();
    expect(container.querySelector('section[aria-label="Channels"]')).toBeNull();
  });

  it("renders nothing when the viewer cannot list chat endpoints", async () => {
    chatEndpointsApi.list.mockRejectedValue(Object.assign(new Error("forbidden"), { status: 403 }));
    await renderGroup();
    expect(container.querySelector('section[aria-label="Channels"]')).toBeNull();
  });

  it("surfaces a failed load with a retry", async () => {
    chatEndpointsApi.list.mockResolvedValue([endpoint({})]);
    chatEndpointsApi.listConversations.mockRejectedValue(new Error("boom"));
    await renderGroup();
    const group = container.querySelector('section[aria-label="Channels"]');
    expect(group).not.toBeNull();
    expect(group!.textContent).toContain("IM channel conversations couldn’t load.");
    const retry = [...group!.querySelectorAll("button")].find((button) => button.textContent === "Retry");
    expect(retry).not.toBeNull();
  });
});
