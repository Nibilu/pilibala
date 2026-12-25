// @vitest-environment jsdom
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { OpenConnectorBrokerCard } from "./OpenConnectorBrokerCard";

const fixture = vi.hoisted(() => ({
  companyId: "company-1",
  access: vi.fn(),
  status: vi.fn(),
  pause: vi.fn(),
  resume: vi.fn(),
  retry: vi.fn(),
  rotate: vi.fn(),
  manualRestore: vi.fn(),
}));
vi.mock("@/api/access", () => ({ accessApi: { getCurrentBoardAccess: fixture.access } }));
vi.mock("@/api/connector-broker", () => ({
  connectorBrokerApi: {
    status: fixture.status,
    pause: fixture.pause,
    resume: fixture.resume,
    retry: fixture.retry,
    rotate: fixture.rotate,
    manualRestore: fixture.manualRestore,
  },
}));
vi.mock("@/context/CompanyContext", () => ({ useCompany: () => ({ selectedCompanyId: fixture.companyId }) }));

const enrolled = {
  enrollment: {
    companyId: "company-1", state: "enrolled", paused: false, brokerTokenId: "t1", brokerScope: "pilibala-company1",
    connectionId: "c1", lastError: null, lastErrorCode: null, nextAttemptAt: null,
    consecutiveHealthFailures: 0, lastEnrolledAt: new Date().toISOString(), lastRotationAt: null,
  },
  broker: { ok: true, baseUrl: "https://connector.example.test/mcp", tokenSource: "env" },
  operatorUserId: "user-1",
};
const failed = (nextAttemptAt: string | null) => ({
  enrollment: {
    ...enrolled.enrollment, state: "error", connectionId: "c1", nextAttemptAt,
    lastError: "Broker MCP returned 503", lastErrorCode: "broker_unavailable",
  },
  broker: { ok: false, error: "HTTP 503" },
  operatorUserId: "user-1",
});

let root: Root;
let container: HTMLDivElement;
let client: QueryClient;
const render = () => flushSync(() => root.render(<QueryClientProvider client={client}><OpenConnectorBrokerCard companyId={fixture.companyId} /></QueryClientProvider>));
async function settle() {
  for (let i = 0; i < 6; i++) await new Promise(resolve => setTimeout(resolve, 0));
}
function button(label: string) {
  const result = [...container.querySelectorAll("button")].find(element => element.textContent === label);
  expect(result, `button "${label}"`).toBeDefined();
  return result!;
}

describe("OpenConnectorBrokerCard (G6 management entry)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    fixture.access.mockResolvedValue({ source: "session", isInstanceAdmin: true, companyIds: ["company-1"] });
    fixture.status.mockResolvedValue(enrolled);
    fixture.pause.mockResolvedValue({ enrollment: { ...enrolled.enrollment, paused: true } });
    fixture.resume.mockResolvedValue({ enrollment: enrolled.enrollment });
    fixture.retry.mockResolvedValue({ enrollment: enrolled.enrollment });
    fixture.rotate.mockResolvedValue({ enrollment: enrolled.enrollment });
    fixture.manualRestore.mockResolvedValue({ enrollment: enrolled.enrollment });
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
    client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  });
  afterEach(() => { flushSync(() => root.unmount()); client.clear(); container.remove(); });

  it("stays hidden for non-admins", async () => {
    fixture.access.mockResolvedValue({ source: "session", isInstanceAdmin: false, companyIds: ["company-1"] });
    render();
    await settle();
    expect(container.textContent).toBe("");
    expect(fixture.status).not.toHaveBeenCalled();
  });

  it("shows the enrolled health state with operator controls and the console link", async () => {
    render();
    await settle();
    expect(container.textContent).toContain("OpenConnector Broker");
    expect(container.textContent).toContain("Enrolled");
    expect(container.textContent).toContain("verified and shared with the company");
    expect(container.textContent).toContain("Broker reachable · https://connector.example.test/mcp");
    const consoleLink = [...container.querySelectorAll("a")].find(a => a.textContent === "Open broker console");
    expect(consoleLink?.getAttribute("href")).toBe("https://connector.example.test");
    expect(button("Pause automatic enrollment")).toBeDefined();
    expect(button("Retry now")).toBeDefined();
    expect(button("Rotate runtime token")).toBeDefined();
    expect(button("Manual restore…")).toBeDefined();
  });

  it("shows failure and scheduled retry, and the manual restore pastes a token", async () => {
    fixture.status.mockResolvedValue(failed(new Date(Date.now() + 60_000).toISOString()));
    render();
    await settle();
    expect(container.textContent).toContain("Retrying");
    expect(container.textContent).toContain("Broker MCP returned 503");
    button("Manual restore…").click();
    await settle();
    const tokenInput = container.querySelector("input[type='password']")!;
    expect(tokenInput).toBeDefined();
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tokenInput, "oc_pasted");
      tokenInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    const form = tokenInput.closest("form")!;
    flushSync(() => form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await settle();
    expect(fixture.manualRestore).toHaveBeenCalledWith("company-1", { token: "oc_pasted" });
  });

  it("surfaces a failed manual restore instead of swallowing it", async () => {
    fixture.status.mockResolvedValue(failed(null));
    fixture.manualRestore.mockRejectedValue(Object.assign(new Error("bad"), { status: 400, body: { message: "The pasted MCP URL does not match" } }));
    render();
    await settle();
    button("Manual restore…").click();
    await settle();
    const tokenInput = container.querySelector("input[type='password']")!;
    flushSync(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(tokenInput, "oc_pasted");
      tokenInput.dispatchEvent(new Event("input", { bubbles: true }));
    });
    flushSync(() => tokenInput.closest("form")!.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true })));
    await settle();
    expect(container.textContent).toContain("The pasted MCP URL does not match");
  });
});
