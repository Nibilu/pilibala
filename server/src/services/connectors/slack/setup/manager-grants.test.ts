import { generateKeyPairSync } from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { createSlackManagerGrants } from "./manager-grants.js";
import type { SlackRegistrationStore } from "./registration.js";

const ENV_KEYS = [
  "PILIBALA_CLOUD_TENANT_SERVER_TOKEN",
  "PILIBALA_MANAGED_CONFIG",
  "PILIBALA_SLACK_MANAGED_SETUP_ENABLED",
  "PILIBALA_CLOUD_CONNECTOR_BASE_URL",
  "PILIBALA_CLOUD_CONNECTOR_ENVIRONMENT",
  "PILIBALA_CLOUD_CONNECTOR_INSTANCE_ID",
  "PILIBALA_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY",
  "PILIBALA_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY",
] as const;

const savedEnv: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>> = {};

function setEnv(values: Partial<Record<(typeof ENV_KEYS)[number], string | undefined>>) {
  for (const key of ENV_KEYS) {
    if (!(key in savedEnv)) savedEnv[key] = process.env[key];
    const next = values[key];
    if (next === undefined) delete process.env[key];
    else process.env[key] = next;
  }
}

function rawPrivateKey(type: "ed25519" | "x25519") {
  const { privateKey } = type === "ed25519" ? generateKeyPairSync("ed25519") : generateKeyPairSync("x25519");
  return Buffer.from(privateKey.export({ format: "jwk" }).d as string, "base64url").toString("base64url");
}

function minimalStore(): SlackRegistrationStore {
  return {
    db: {} as SlackRegistrationStore["db"],
    options: {
      publicOrigin: () => "https://pilibala.pilibala.app",
      webhookOrigin: () => "https://pilibala.pilibala.app",
      withLock: async <T>(_id: string, fn: (lease: { assertOwned: () => Promise<void> }) => Promise<T>) => fn({ assertOwned: async () => {} }),
    },
    endpoint: async () => { throw new Error("unused"); },
    origin: (value: string) => new URL(value).origin,
    api: async () => { throw new Error("unused"); },
  } as unknown as SlackRegistrationStore;
}

afterEach(() => {
  for (const key of ENV_KEYS) {
    if (key in savedEnv) {
      if (savedEnv[key] === undefined) delete process.env[key];
      else process.env[key] = savedEnv[key];
      delete savedEnv[key];
    }
  }
});

describe("createSlackManagerGrants defaultMethod on Cloud vs self-hosted", () => {
  it("selects managed setup on pre-pool Cloud stacks where isCloudManagedInstance is true without runtime identity", () => {
    setEnv({
      PILIBALA_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      PILIBALA_SLACK_MANAGED_SETUP_ENABLED: "true",
      PILIBALA_CLOUD_CONNECTOR_BASE_URL: "https://my.pilibala.app",
      PILIBALA_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      PILIBALA_CLOUD_CONNECTOR_INSTANCE_ID: "stack-pilibala",
      PILIBALA_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
      PILIBALA_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("managed");
  });

  it("stays automatic on self-hosted instances even when managed env flag is set", () => {
    setEnv({
      PILIBALA_CLOUD_TENANT_SERVER_TOKEN: undefined,
      PILIBALA_MANAGED_CONFIG: undefined,
      PILIBALA_SLACK_MANAGED_SETUP_ENABLED: "true",
      PILIBALA_CLOUD_CONNECTOR_BASE_URL: "https://my.pilibala.app",
      PILIBALA_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      PILIBALA_CLOUD_CONNECTOR_INSTANCE_ID: "self-hosted-1",
      PILIBALA_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
      PILIBALA_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("automatic");
  });

  it("stays automatic on Cloud stacks when PILIBALA_SLACK_MANAGED_SETUP_ENABLED is not true", () => {
    setEnv({
      PILIBALA_CLOUD_TENANT_SERVER_TOKEN: "tenant-token-fixture",
      PILIBALA_SLACK_MANAGED_SETUP_ENABLED: "false",
      PILIBALA_CLOUD_CONNECTOR_BASE_URL: "https://my.pilibala.app",
      PILIBALA_CLOUD_CONNECTOR_ENVIRONMENT: "production",
      PILIBALA_CLOUD_CONNECTOR_INSTANCE_ID: "stack-pilibala",
      PILIBALA_CLOUD_CONNECTOR_SIGN_PRIVATE_KEY: rawPrivateKey("ed25519"),
      PILIBALA_CLOUD_CONNECTOR_SEAL_PRIVATE_KEY: rawPrivateKey("x25519"),
    });
    const grants = createSlackManagerGrants(minimalStore());
    expect(grants.defaultMethod()).toBe("automatic");
  });
});
