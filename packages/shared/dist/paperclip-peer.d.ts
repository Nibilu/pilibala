import { type ConnectionAgentInstructions, type ConnectionInstructionTemplate } from "./connection-instructions.js";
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
export declare const PILIBALA_PEER_MCP_PATH = "/mcp/pilibala";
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
/** The other Pilibala this MCP address points at, or null for any other server. */
export declare function pilibalaPeerFromMcpUrl(value: string | null | undefined): PilibalaPeer | null;
/** True when the peer is this same instance, under any of its own origins. */
export declare function isSamePilibalaInstance(peer: PilibalaPeer, ownOrigins: Array<string | null | undefined>): boolean;
export declare const PILIBALA_PEER_INSTRUCTIONS_TEMPLATE_ID = "pilibala.peer";
/** Default guidance for a peer connection; the connection screen edits and resets against it. */
export declare function pilibalaPeerInstructionTemplate(peer: PilibalaPeer): ConnectionInstructionTemplate;
/** Standing guidance attached to a new peer connection. People can edit or turn it off. */
export declare function pilibalaPeerAgentInstructions(peer: PilibalaPeer): ConnectionAgentInstructions;
//# sourceMappingURL=paperclip-peer.d.ts.map