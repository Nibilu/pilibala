// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, expect, it, vi } from "vitest";
import { TooltipProvider } from "./ui/tooltip";
import { TaskListToolbar } from "./TaskListToolbar";

vi.mock("./IssueFiltersPopover", () => ({ IssueFiltersPopover: () => <button>Filter</button> }));
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
afterEach(() => vi.useRealTimers());

it("keeps typing local and waits for composition before searching", async () => {
  vi.useFakeTimers();
  const onQueryChange = vi.fn();
  const container = document.createElement("div");
  document.body.append(container);
  const root = createRoot(container);
  await act(async () => root.render(<TooltipProvider><TaskListToolbar view="all" onViewChange={() => {}} query="" onQueryChange={onQueryChange} layout="list" onLayoutChange={() => {}} allExpanded={false} onToggleExpanded={() => {}} onNewTask={() => {}} filters={{} as never} /></TooltipProvider>));
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Search tasks"]')!;
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!;
  await act(async () => {
    input.dispatchEvent(new CompositionEvent("compositionstart", { bubbles: true }));
    setValue.call(input, "nihao");
    input.dispatchEvent(new Event("input", { bubbles: true }));
    vi.advanceTimersByTime(1000);
  });
  expect(input.value).toBe("nihao");
  expect(onQueryChange).not.toHaveBeenCalled();
  await act(async () => {
    input.dispatchEvent(new CompositionEvent("compositionend", { bubbles: true }));
    vi.advanceTimersByTime(251);
  });
  // The timer is installed after React processes compositionend.
  await act(async () => vi.advanceTimersByTime(251));
  expect(onQueryChange).toHaveBeenCalledWith("nihao");
  await act(async () => root.unmount());
  container.remove();
});
