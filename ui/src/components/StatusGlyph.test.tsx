// @vitest-environment jsdom
import { act } from "react";
import { createRoot } from "react-dom/client";
import { expect, it } from "vitest";
import { StatusGlyph } from "./StatusGlyph";

async function renderGlyph(ui: React.ReactElement) {
  const host = document.body.appendChild(document.createElement("div"));
  const root = createRoot(host);
  await act(async () => root.render(ui));
  return { host, unmount: async () => { await act(async () => root.unmount()); host.remove(); } };
}

// Fork-perf regression lock: the in-progress glyph must stay an HTML ring whose
// transform animation can composite. A spinning inline SVG forces a full
// main-thread paint lifecycle every frame (~10% of a core per visible glyph on
// list pages — see the InProgressRing doc in StatusGlyph.tsx).
it("in_progress renders the composited HTML ring, never a spinning SVG", async () => {
  const { host, unmount } = await renderGlyph(<StatusGlyph status="in_progress" title="In Progress" />);
  try {
    const glyph = host.querySelector('[role="img"][aria-label="In Progress"]') as HTMLElement;
    expect(glyph).toBeTruthy();
    expect(glyph.tagName).toBe("SPAN");
    expect(glyph.querySelector("svg")).toBeNull();
    expect(glyph.classList.contains("motion-safe:animate-spin")).toBe(true);
    // The rotation must be eligible for compositor promotion…
    expect(glyph.style.willChange).toBe("transform");
    // …and frame-capped: steps() bounds the per-frame lifecycle cost in
    // browsers that tick CSS animations on the main thread.
    expect(glyph.style.animationTimingFunction).toBe("steps(12, end)");
  } finally {
    await unmount();
  }
});

it("in_progress without a title stays decorative and picks up the status colour var", async () => {
  const { host, unmount } = await renderGlyph(<StatusGlyph status="in_progress" />);
  try {
    const glyph = host.firstElementChild as HTMLElement;
    expect(glyph.getAttribute("aria-hidden")).toBe("true");
    expect(glyph.style.color).toBe("var(--status-task-icon-in_progress)");
    expect(glyph.style.borderTopColor).toBe("transparent");
  } finally {
    await unmount();
  }
});

it("other statuses keep the static Lucide SVG glyph without the spin class", async () => {
  const { host, unmount } = await renderGlyph(<StatusGlyph status="done" title="Done" />);
  try {
    const glyph = host.querySelector('[role="img"][aria-label="Done"]')!;
    expect(glyph.tagName).toBe("svg");
    expect(glyph.classList.contains("motion-safe:animate-spin")).toBe(false);
  } finally {
    await unmount();
  }
});
