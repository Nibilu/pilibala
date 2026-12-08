import { expect, it } from "vitest";
import { pilibalaCloudEnrollmentPrincipal } from "./pilibala-cloud-connector-principal.js";

it("uses the same enrollment principal namespace for users and local board actors", () => {
  expect(pilibalaCloudEnrollmentPrincipal({ userId: "fixture-user", source: "session" })).toBe("user:fixture-user");
  expect(pilibalaCloudEnrollmentPrincipal({ source: "local_implicit" })).toBe("source:local_implicit");
  expect(pilibalaCloudEnrollmentPrincipal({ userId: "source:local_implicit" })).toBe("user:source:local_implicit");
  expect(pilibalaCloudEnrollmentPrincipal({})).toBe("source:board");
});
