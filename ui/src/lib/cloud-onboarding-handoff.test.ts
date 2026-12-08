import { describe, expect, it } from "vitest";
import type { CloudInstanceHealthStatus } from "@/api/health";
import { cloudDesktopOnboardingUrl } from "./cloud-onboarding-handoff";

const cloud: CloudInstanceHealthStatus = {
  managed: true,
  managedBy: "pilibala-cloud",
  stackSlug: "example-workspace",
  cloudBaseUrl: "https://my.pilibala.app/control-plane",
};
const canonicalOrigin = "https://example-workspace.pilibala.app";
const alias = "https://old-workspace.pilibala.app";

describe("Cloud desktop onboarding link", () => {
  it("uses the canonical HTTPS tenant rather than the current alias or fixture host", () => {
    const claimed = { ...cloud, runtimeIdentity: { canonicalOrigin, stackSlug: "example-workspace" } };
    expect(cloudDesktopOnboardingUrl(claimed, alias)).toBe(canonicalOrigin + "/onboarding");
    expect(cloudDesktopOnboardingUrl(claimed, "http://127.0.0.1:3811")).toBe(canonicalOrigin + "/onboarding");
  });

  it("uses the current HTTPS tenant for older stacks without runtime identity", () => {
    expect(cloudDesktopOnboardingUrl(cloud, alias)).toBe(alias + "/onboarding");
  });

  it.each([
    "https://example-workspace.pilibala.app/invite/secret",
    "https://example-workspace.pilibala.app/?token=secret",
    "https://example-workspace.pilibala.app/#secret",
    "https://someone:secret@example-workspace.pilibala.app",
    "http://example-workspace.pilibala.app",
    "https://localhost",
    "https://my.pilibala.app",
    "javascript:alert(1)",
  ])("does not use invalid or non-tenant runtime origin %s", (invalidOrigin) => {
    const claimed = { ...cloud, runtimeIdentity: { canonicalOrigin: invalidOrigin, stackSlug: "example-workspace" } };
    expect(cloudDesktopOnboardingUrl(claimed, alias)).toBe(alias + "/onboarding");
  });

  it("does not generate local or control-plane handoff URLs for real Cloud tenants", () => {
    expect(cloudDesktopOnboardingUrl(cloud, "http://127.0.0.1:3811")).toBeNull();
    expect(cloudDesktopOnboardingUrl(cloud, "https://localhost")).toBeNull();
    expect(cloudDesktopOnboardingUrl(cloud, "https://my.pilibala.app")).toBeNull();
  });

  it("does not fall back to localhost even if a partial Cloud response has no control plane", () => {
    expect(cloudDesktopOnboardingUrl({ ...cloud, cloudBaseUrl: null }, "http://127.0.0.1:3811")).toBeNull();
  });
});
