// @vitest-environment jsdom
import { act, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ChatConversation, ChatEndpoint } from "@/api/chatEndpoints";
import { AgentConversationSidebar } from "./AgentConversationSidebar";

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

const AGENTS = [
  { id: "a1", name: "Chief of Staff", role: "ceo", status: "active", companyId: COMPANY_ID },
] as unknown as Parameters<typeof AgentConversationSidebar>[0]["agents"];

function endpoint(): ChatEndpoint {
  return {
    id: "ep-1",
    companyId: COMPANY_ID,
    provider: "telegram",
    status: "active",
    assignedAgentId: "a1",
    assignedAgentName: "Chief of Staff",
    allowUnlinkedPeople: false,
  } as ChatEndpoint;
}

function conversation(): ChatConversation {
  return {
    id: "c1",
    externalLabel: "#amb487-verify",
    issueId: "iss-1",
    issueIdentifier: "AMB-1",
    issueTitle: "Channel task",
    state: "active",
    updatedAt: "2026-12-17T10:00:00Z",
  } as ChatConversation;
}

function renderSidebar(companyId: string | null): { container: HTMLDivElement; root: Root } {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  client.setQueryData(["chat-endpoints", companyId ?? ""], [endpoint()]);
  client.setQueryData(["chat-endpoints", "ep-1", "conversations"], [conversation()]);
  const root = createRoot(container);
  act(() => {
    root.render(
      <MemoryRouter initialEntries={["/PAP/chats/chief-of-staff"]}>
        <QueryClientProvider client={client}>
          <AgentConversationSidebar agents={AGENTS} activeId="a1" companyId={companyId} />
        </QueryClientProvider>
      </MemoryRouter>,
    );
  });
  return { container, root };
}

describe("AgentConversationSidebar Channels group (R3)", () => {
  let container: HTMLDivElement;
  let root: Root | null = null;

  beforeEach(() => {
    chatEndpointsApi.list.mockResolvedValue([endpoint()]);
    chatEndpointsApi.listConversations.mockResolvedValue([conversation()]);
  });

  afterEach(() => {
    act(() => root?.unmount());
    root = null;
    container?.remove();
    vi.clearAllMocks();
  });

  it("renders the Channels group beneath the roster when the company has bound IM threads", async () => {
    ({ container, root } = renderSidebar(COMPANY_ID));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    const group = container.querySelector('section[aria-label="Channels"]');
    expect(group).not.toBeNull();
    const row = group!.querySelector("a");
    expect(row?.textContent).toContain("#amb487-verify");
    expect(row?.getAttribute("href")).toBe("/issues/AMB-1");
    // The roster itself is untouched: the agent row still leads.
    const roster = container.querySelector('nav[aria-label="Agent conversations"]');
    expect(roster).not.toBeNull();
    expect(roster!.textContent).toContain("Chief of Staff");
    // Roster first, Channels after it.
    expect(roster!.compareDocumentPosition(group!)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it("renders no Channels group without a companyId (design guide and storybook stay as they are)", async () => {
    ({ container, root } = renderSidebar(null));
    await act(async () => { await Promise.resolve(); });
    await act(async () => { await Promise.resolve(); });
    expect(chatEndpointsApi.list).not.toHaveBeenCalled();
    expect(container.querySelector('section[aria-label="Channels"]')).toBeNull();
  });
});
