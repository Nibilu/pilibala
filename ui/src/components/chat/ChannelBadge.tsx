import { MessagesSquare } from "lucide-react";
import type { ChatProvider } from "@/api/chatEndpoints";
import { AppLogo } from "@/pages/apps/AppLogo";
import { cn } from "@/lib/utils";

export const chatProviderNames: Record<ChatProvider, string> = {
  slack: "Slack",
  github: "GitHub",
  discord: "Discord",
  "microsoft-teams": "Microsoft Teams",
  telegram: "Telegram",
  speko: "Speko",
  agentmail: "AgentMail",
  "imessage-photon": "iMessage Photon",
};

/**
 * The origin-channel badge for tasks created through an IM chat channel.
 * Known providers render their bundled channel mark; an unknown provider
 * falls back to the generic channel glyph. Purely presentational: the badge
 * never gates task actions or authorization.
 */
export function ChannelBadge({ provider, className }: { provider?: string | null; className?: string }) {
  const known = typeof provider === "string" && provider in chatProviderNames ? (provider as ChatProvider) : null;
  const label = known ? chatProviderNames[known] : "Chat channel";
  return (
    <span className={cn("inline-flex size-4 shrink-0 items-center justify-center", className)} title={label}>
      {known ? (
        <AppLogo name={label} brandKey={known} compact className="size-4! rounded-sm bg-transparent" />
      ) : (
        <span className="flex size-4 items-center justify-center rounded-sm bg-muted">
          <MessagesSquare className="size-3 text-muted-foreground" aria-hidden="true" />
        </span>
      )}
      <span className="sr-only">{label}</span>
    </span>
  );
}
