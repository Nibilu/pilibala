import { useMemo } from "react";
import { useQueries, useQuery } from "@tanstack/react-query";
import {
  chatEndpointsApi,
  type ChatConversation,
  type ChatEndpoint,
  type ChatProvider,
} from "@/api/chatEndpoints";
import { useChatConnectorsEnabled, chatProviderVisible } from "@/hooks/useChatConnectorsEnabled";
import { queryKeys } from "@/lib/queryKeys";
import { NavLink } from "@/lib/router";
import { useSidebar } from "@/context/SidebarContext";
import { StatusBadge } from "@/components/StatusBadge";
import { ChannelBadge } from "@/components/chat/ChannelBadge";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

/** First version bounds the group; older threads stay reachable in Apps → Chat. */
const MAX_CHANNEL_ROWS = 20;

export interface AgentChannelThread {
  /** Endpoint id + conversation id; conversation ids repeat across endpoints. */
  key: string;
  provider: ChatProvider;
  conversation: ChatConversation;
}

/** One row per bound external thread (a chat_channel task), newest activity first. */
export function aggregateChannelThreads(
  endpoints: ChatEndpoint[],
  conversationsByEndpoint: ChatConversation[][],
): AgentChannelThread[] {
  return endpoints
    .flatMap((endpoint, index) =>
      (conversationsByEndpoint[index] ?? [])
        .filter((conversation) => conversation.issueId)
        .map((conversation) => ({
          key: `${endpoint.id}:${conversation.id}`,
          provider: endpoint.provider,
          conversation,
        })),
    )
    .sort(
      (a, b) =>
        new Date(b.conversation.updatedAt).getTime() -
        new Date(a.conversation.updatedAt).getTime(),
    )
    .slice(0, MAX_CHANNEL_ROWS);
}

/**
 * The agent chat sidebar's Channels group: the IM interaction history entry
 * point. Rows are bound external threads, not connection identities —
 * connection management stays in the agent detail Channels panel and Apps →
 * Chat. The group renders only when bound threads exist.
 */
export function AgentChatChannelsGroup({ companyId }: { companyId: string | null }) {
  const { enabled } = useChatConnectorsEnabled();
  const { isMobile, setSidebarOpen } = useSidebar();

  const endpointsQuery = useQuery({
    queryKey: queryKeys.chatEndpoints.list(companyId ?? ""),
    queryFn: () => chatEndpointsApi.list(companyId!),
    enabled: enabled && !!companyId,
  });
  const accessUnavailable = !!endpointsQuery.error && "status" in endpointsQuery.error
    && [401, 403, 404].includes(Number((endpointsQuery.error as { status?: unknown }).status));

  const endpoints = useMemo(
    () =>
      (endpointsQuery.data ?? []).filter(
        (endpoint) =>
          endpoint.status !== "archived" && chatProviderVisible(endpoint.provider, enabled),
      ),
    [endpointsQuery.data, enabled],
  );

  const conversationQueries = useQueries({
    queries: endpoints.map((endpoint) => ({
      queryKey: queryKeys.chatEndpoints.conversations(endpoint.id),
      queryFn: () => chatEndpointsApi.listConversations(endpoint.id),
      enabled,
    })),
  });

  const loaded = !endpointsQuery.isLoading && conversationQueries.every((query) => query.isSuccess || query.isError);
  const conversations = conversationQueries.map((query) => query.data ?? []);
  // A viewer without connection management sees no group rather than an error;
  // real load failures still surface with a retry.
  const failed = conversationQueries.length > 0 && conversationQueries.every((query) => query.isError);
  const allThreads = useMemo(
    () => (loaded ? aggregateChannelThreads(endpoints, conversations) : []),
    [loaded, endpoints, conversationQueries],
  );
  const threads = allThreads.slice(0, MAX_CHANNEL_ROWS);
  const hiddenCount = Math.max(0, allThreads.length - threads.length);

  if (!enabled || !companyId || accessUnavailable) return null;
  if (!loaded) return null;
  if (!allThreads.length) {
    if (!failed) return null;
    return (
      <section aria-label="Channels" className="flex flex-col gap-0.5">
        <ChannelGroupHeader />
        <div role="status" className="flex flex-wrap items-center gap-2 px-4 py-1.5 text-xs text-muted-foreground">
          <span>IM channel conversations couldn’t load.</span>
          <button
            type="button"
            className="font-medium text-foreground underline-offset-2 hover:underline"
            onClick={() => conversationQueries.forEach((query) => void query.refetch())}
          >
            Retry
          </button>
        </div>
      </section>
    );
  }
  return (
    <section aria-label="Channels" className="flex flex-col gap-0.5">
      <ChannelGroupHeader />
      {threads.map((thread) => {
        const state = thread.conversation.state;
        return (
          <NavLink
            key={thread.key}
            to={`/issues/${thread.conversation.issueIdentifier ?? thread.conversation.issueId}`}
            onClick={() => { if (isMobile) setSidebarOpen(false); }}
            className={({ isActive }) =>
              cn(
                "mx-2 flex items-start gap-2.5 rounded-lg px-2 py-1.5 text-left text-(length:--text-compact) font-medium transition-colors",
                isActive
                  ? "bg-sidebar-accent text-sidebar-accent-foreground"
                  : "text-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
              )
            }
          >
            <ChannelBadge provider={thread.provider} className="mt-0.5" />
            <span className="min-w-0 flex-1">
              <span className={cn("block truncate", ANALYTICS_MASK_CLASS)}>{thread.conversation.externalLabel}</span>
              <span className="block truncate text-(length:--text-nano) font-normal text-muted-foreground">
                {thread.conversation.issueIdentifier ? <span className="font-mono">{thread.conversation.issueIdentifier}</span> : null}
                {thread.conversation.issueTitle ? ` ${thread.conversation.issueTitle}` : ""}
              </span>
            </span>
            {state === "completed" ? (
              <span className="shrink-0 pt-0.5 text-(length:--text-nano) font-normal text-muted-foreground">Completed</span>
            ) : state !== "active" ? (
              <StatusBadge status={state} className="mt-0.5" />
            ) : null}
          </NavLink>
        );
      })}
      {hiddenCount > 0 && (
        <NavLink
          to="/apps"
          onClick={() => { if (isMobile) setSidebarOpen(false); }}
          className="mx-2 rounded-lg px-2 py-1 text-(length:--text-nano) text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-accent-foreground"
        >
          +{hiddenCount} more in Apps → Chat
        </NavLink>
      )}
    </section>
  );
}

function ChannelGroupHeader() {
  return (
    <div className="flex min-h-9 items-center px-4 py-1.5">
      <span className="font-mono text-(length:--text-nano) font-medium uppercase tracking-widest text-muted-foreground/60">Channels</span>
    </div>
  );
}
