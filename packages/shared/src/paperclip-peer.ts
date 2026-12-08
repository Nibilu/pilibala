import { defaultConnectionAgentInstructions, type ConnectionAgentInstructions, type ConnectionInstructionTemplate } from "./connection-instructions.js";

/**
 * Another Pilibala instance connected through "Connect your own MCP server".
 *
 * Every Pilibala serves its assistant connection at the same path. Recognizing
 * that address lets setup name the connection after the instance it reaches and
 * tell agents those tools act somewhere else. Agents already have their own
 * Pilibala tools, so without this the two sets look alike: same names, same
 * product in every description.
 *
 * Everything here is derived from the address the person typed. Nothing the
 * remote server returns is used, so a remote instance cannot choose the name or
 * the instructions agents read.
 */
export const PILIBALA_PEER_MCP_PATH = "/mcp/pilibala";

export interface PilibalaPeer {
  /** `https://acme.pilibala.app` */
  origin: string;
  /** `acme.pilibala.app`, with a port when one is present. */
  host: string;
  /** Short distinctive part of the host: `acme`, `staging`, `localhost-3101`. */
  label: string;
  /** Default connection name. The label comes first so it reads distinctively. */
  name: string;
  /** Tool-name prefix agents see. Derived from the address, so renaming never changes it. */
  toolNamespace: string;
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]", "::1"]);
const GENERIC_HOST_LABELS = new Set(["www", "pilibala"]);

function isIpAddress(hostname: string) {
  return /^\d{1,3}(?:\.\d{1,3}){3}$/.test(hostname) || hostname.startsWith("[");
}

function hostLabel(url: URL): string {
  const hostname = url.hostname.toLowerCase();
  if (LOOPBACK_HOSTNAMES.has(hostname) || isIpAddress(hostname) || !hostname.includes(".")) {
    const base = hostname.replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "pilibala";
    return url.port ? `${base}-${url.port}` : base;
  }
  const parts = hostname.split(".");
  // Drop the registrable domain (approximated as the last two labels) and
  // generic labels, so `acme.pilibala.app` becomes `acme` and
  // `pilibala.staging.pilibala.app` becomes `staging`.
  const subdomain = (parts.length >= 3 ? parts.slice(0, -2) : parts.slice(0, -1))
    .filter((part) => !GENERIC_HOST_LABELS.has(part));
  const chosen = subdomain.length > 0 ? subdomain : parts.slice(0, -1);
  const label = chosen.join("-").replace(/[^a-z0-9-]+/g, "-").replace(/^-+|-+$/g, "");
  return label.slice(0, 40) || "pilibala";
}

/** The other Pilibala this MCP address points at, or null for any other server. */
export function pilibalaPeerFromMcpUrl(value: string | null | undefined): PilibalaPeer | null {
  if (!value) return null;
  let url: URL;
  try {
    url = new URL(value.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.pathname.replace(/\/+$/, "") !== PILIBALA_PEER_MCP_PATH) return null;
  const label = hostLabel(url);
  return {
    origin: url.origin,
    host: url.host,
    label,
    name: label === "pilibala" ? `Pilibala ${url.host}` : `${label} Pilibala`,
    toolNamespace: label === "pilibala" ? "pilibala" : `${label}-pilibala`,
  };
}

function loopbackEquivalent(url: URL) {
  const hostname = url.hostname.toLowerCase();
  const port = url.port || (url.protocol === "https:" ? "443" : "80");
  return LOOPBACK_HOSTNAMES.has(hostname) ? `${url.protocol}//loopback:${port}` : `${url.protocol}//${url.host.toLowerCase()}`;
}

/** True when the peer is this same instance, under any of its own origins. */
export function isSamePilibalaInstance(peer: PilibalaPeer, ownOrigins: Array<string | null | undefined>): boolean {
  const target = loopbackEquivalent(new URL(peer.origin));
  return ownOrigins.some((origin) => {
    if (!origin) return false;
    try {
      return loopbackEquivalent(new URL(origin)) === target;
    } catch {
      return false;
    }
  });
}

export const PILIBALA_PEER_INSTRUCTIONS_TEMPLATE_ID = "pilibala.peer";

/** Default guidance for a peer connection; the connection screen edits and resets against it. */
export function pilibalaPeerInstructionTemplate(peer: PilibalaPeer): ConnectionInstructionTemplate {
  return {
    id: PILIBALA_PEER_INSTRUCTIONS_TEMPLATE_ID,
    version: 1,
    text: [
      `These tools act on a different Pilibala instance at ${peer.origin}, not the Pilibala you work in.`,
      "For your own tasks, comments and documents, keep using your own Pilibala tools.",
      `Use these tools only when your task asks you to send, read or update work on ${peer.host}.`,
      `Whatever you send there is visible to that instance's organization, so include only what the task asks you to share.`,
      `Task IDs and links from ${peer.host} do not exist in your own Pilibala: quote the full ${peer.origin} links these tools return.`,
    ].join(" "),
  };
}

/** Standing guidance attached to a new peer connection. People can edit or turn it off. */
export function pilibalaPeerAgentInstructions(peer: PilibalaPeer): ConnectionAgentInstructions {
  return defaultConnectionAgentInstructions(pilibalaPeerInstructionTemplate(peer))!;
}
