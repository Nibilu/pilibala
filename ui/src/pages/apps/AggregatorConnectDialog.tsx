import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { aggregatorManagementUrl } from "@pilibalaai/shared/aggregator-apps";
import { Label } from "@/components/ui/label";
import { ExternalLink } from "lucide-react";
import type { AggregatorAppCatalogEntry, AggregatorAppRoute } from "@pilibalaai/shared/aggregator-app-catalog";
import { isToolConnectionAttentionHealth, type OpenConnectorManagedConnection, type ToolConnection } from "@pilibalaai/shared";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AppLogo } from "./AppLogo";
import { remoteMcpProviders } from "@/features/connections/remote-mcp/providers";
import { ComposioAppSetup } from "./ComposioAppSetup";
import { OpenConnectorServiceConnect } from "./OpenConnectorServiceConnect";
import { toolsApi } from "@/api/tools";
import { accessApi } from "@/api/access";
import { useAccountIdentity } from "@/api/companies-query";
import { useCompany } from "@/context/CompanyContext";
import { useToast } from "@/context/ToastContext";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export function aggregatorAppConnectHref(route: AggregatorAppRoute, connection?: ToolConnection) {
  const params = new URLSearchParams({ source: route.provider, targetToolkit: route.toolkit });
  if (connection) params.set(connection.status === "draft" ? "resume" : "reconnect", connection.id);
  return `/apps/connect?${params}`;
}

export function AggregatorConnectDialog({ app, connections, initialProvider, onClose, onNavigate }: {
  app: AggregatorAppCatalogEntry;
  connections: Partial<Record<AggregatorAppRoute["provider"], ToolConnection[]>>;
  initialProvider?: AggregatorAppRoute["provider"];
  onClose: () => void;
  onNavigate: (href: string) => void;
}) {
  const [selectedAccountId, setSelectedAccountId] = useState("");
  const [selected, setSelected] = useState<AggregatorAppRoute | null>(() => app.routes.find(route => route.provider === initialProvider) ?? (app.routes.length === 1 ? app.routes[0] : null));
  const canChooseProvider = app.routes.length > 1;
  const existing = selected ? connections[selected.provider] ?? [] : [];
  const usableConnection = existing.find((connection) => connection.status === "active" && connection.enabled && !isToolConnectionAttentionHealth(connection.healthStatus));
  const account = existing.find(connection => connection.id === selectedAccountId) ?? usableConnection ?? existing[0];
  const managementUrl = selected ? aggregatorManagementUrl(selected.provider,
    typeof account?.config?.managementUrl === "string" ? account.config.managementUrl
      : typeof account?.config?.url === "string" ? account.config.url : null) : null;
  const provider = selected ? remoteMcpProviders[selected.provider] : null;
  function choose(route: AggregatorAppRoute) {
    const accounts = connections[route.provider] ?? [];
    if (accounts.length === 0) onNavigate(aggregatorAppConnectHref(route));
    else setSelected(route);
  }
  return <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
    <DialogContent className={ANALYTICS_MASK_CLASS}>
      <DialogHeader>
        <DialogTitle>{provider ? `Connect ${app.name} through ${provider.name}` : `Connect ${app.name}`}</DialogTitle>
        <DialogDescription className={selected?.provider === "composio" ? "sr-only" : undefined}>{selected?.provider === "composio"
          ? `Choose a saved Composio account or connect a new one to use ${app.name}.`
          : selected?.provider === "open-connector"
          ? `Your Pilibala broker gateway is already saved. Authorize ${app.name} directly — vendor credentials stay on the broker.`
          : provider
          ? `Your ${provider.name} gateway is already saved. ${app.name} authorization is managed inside ${provider.name}.`
          : "Which service would you like to use? This service handles the connection and requests to this app."}</DialogDescription>
      </DialogHeader>
      {!selected ? <div className="space-y-2">{[...app.routes].sort((a, b) => Number(Boolean(connections[b.provider]?.length)) - Number(Boolean(connections[a.provider]?.length))).map((route) => {
        const accounts = connections[route.provider] ?? [];
        const name = remoteMcpProviders[route.provider].name;
        const status = accounts.some((connection) => connection.status === "active" && connection.enabled && !isToolConnectionAttentionHealth(connection.healthStatus))
          ? "Already connected" : accounts.some((connection) => connection.status === "draft") ? "Setup incomplete" : accounts.length ? "Needs attention" : "Set up a connection";
        return <button type="button" key={route.provider} onClick={() => choose(route)}
          className="flex w-full items-center gap-3 rounded-lg border border-border px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
          <AppLogo name={name} brandKey={route.provider} size={24} />
          <div className="min-w-0 flex-1"><div className="text-sm font-medium">{name}</div><div className="text-xs text-muted-foreground">{status}</div></div>
          <span className="text-xs text-muted-foreground">Continue →</span>
        </button>;
      })}</div> : <div className="space-y-4">
        {selected.provider !== "composio" ? <div className="space-y-2"><Label htmlFor="aggregator-account">{provider!.name} account</Label>
          <select id="aggregator-account" value={account?.id ?? ""} onChange={event => setSelectedAccountId(event.target.value)} className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm", ANALYTICS_MASK_CLASS)}>
            {existing.map(connection => <option key={connection.id} value={connection.id}>{connection.name}</option>)}
          </select>
        </div> : null}
        {selected.provider === "composio" ? <ComposioAppSetup name={app.name} toolkit={selected.toolkit} connections={existing.filter(connection => connection.status === "active" && connection.enabled && !isToolConnectionAttentionHealth(connection.healthStatus))} onClose={onClose}
          onBack={canChooseProvider ? () => setSelected(null) : undefined} onConnectNew={() => onNavigate(`${aggregatorAppConnectHref(selected)}&new=1`)} /> : null}
        {selected.provider === "open-connector" && account ? <OpenConnectorAccountsPanel
          gateway={account} service={selected.toolkit} appName={app.name}
          onClose={onClose} onConnected={onClose}
          onBack={canChooseProvider ? () => setSelected(null) : undefined}
          resumeHref={account.status === "draft" ? aggregatorAppConnectHref(selected, account) : undefined} /> : null}
        {selected.provider === "open-connector" && !account ? <div className="space-y-3">
          <p className="text-sm text-muted-foreground">No broker gateway is saved yet. Set it up once, then every service authorizes directly from here.</p>
          <Button className="w-full" onClick={() => onNavigate(aggregatorAppConnectHref(selected))}>Set up the broker gateway</Button>
        </div> : null}

      </div>}
      {(!selected || (selected.provider !== "composio" && selected.provider !== "open-connector")) ? <DialogFooter className="sm:items-center sm:justify-between">
        <Button variant="ghost" onClick={selected && canChooseProvider ? () => setSelected(null) : onClose}>{selected && canChooseProvider ? "Back" : "Cancel"}</Button>
        {selected ? <div className="flex flex-wrap items-center gap-3">
          {managementUrl ? <Button asChild><a href={managementUrl} target="_blank" rel="noopener noreferrer" onClick={onClose}>Continue<ExternalLink className="size-4" /></a></Button> : null}
          <Button variant="link" size="sm" className="h-auto p-0 text-xs text-muted-foreground hover:text-foreground" onClick={() => onNavigate(`${aggregatorAppConnectHref(selected)}&new=1`)}>Connect a new account</Button>
        </div> : null}
      </DialogFooter> : null}
    </DialogContent>
  </Dialog>;
}

const OPEN_CONNECTOR_ACCOUNTS_KEY = (gatewayId: string) => ["tools", "open-connector", "connections", gatewayId] as const;

function openConnectorAccountLabel(status: string | undefined): string {
  switch (status) {
    case "active": case "connected": return "Connected";
    case "reauth_required": return "Needs sign-in";
    case "error": return "Needs attention";
    case "disconnected": return "Disconnected";
    default: return "Unknown state";
  }
}

function openConnectorAccountName(account: OpenConnectorManagedConnection): string {
  const name = (typeof account.displayName === "string" && account.displayName) || (typeof account.accountLabel === "string" && account.accountLabel)
    || (typeof account.alias === "string" && account.alias) || (typeof account.connectionName === "string" && account.connectionName)
    || (typeof account.id === "string" && account.id) || "account";
  const accountId = typeof account.providerAccountId === "string" && account.providerAccountId && account.providerAccountId !== name
    ? ` (${account.providerAccountId})` : "";
  return `${name}${accountId}`;
}

/**
 * G9 binding-page account selector for a broker service: lists the broker accounts
 * bound to this service (with the Pilibala binder), lets the member reuse one or
 * connect a new one, and offers per-account disconnect (binder or admin only —
 * the server enforces the same rule).
 */
export function OpenConnectorAccountsPanel({ gateway, service, appName, onConnected, onClose, onBack, resumeHref }: {
  gateway: ToolConnection;
  service: string;
  appName: string;
  onConnected: () => void;
  onClose: () => void;
  onBack?: () => void;
  resumeHref?: string;
}) {
  const queryClient = useQueryClient();
  const { userId, settled } = useAccountIdentity();
  const { selectedCompanyId } = useCompany();
  const { pushToast } = useToast();
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const gatewayUsable = gateway.status === "active" && gateway.enabled && !isToolConnectionAttentionHealth(gateway.healthStatus);

  const accountsQuery = useQuery({
    queryKey: OPEN_CONNECTOR_ACCOUNTS_KEY(gateway.id),
    queryFn: () => toolsApi.openConnectorConnections(gateway.id),
    enabled: gatewayUsable && settled,
  });
  // The signed-in member's own broker scope key (AMB-516 G1) — shown so the
  // personal enrollment state is visible next to the shared gateway accounts.
  const userTokenQuery = useQuery({
    queryKey: ["connector-broker-user-token", selectedCompanyId],
    queryFn: () => toolsApi.getConnectorBrokerUserToken(selectedCompanyId!),
    enabled: Boolean(selectedCompanyId) && settled,
    staleTime: 30_000,
  });
  const userToken = userTokenQuery.data?.userToken;
  const accounts = (accountsQuery.data ?? []).filter(account => account.service === service);
  const connectNew = selectedAccountId === "__new__";
  const selectedAccount = !connectNew
    ? accounts.find(account => account.id === selectedAccountId) ?? accounts[0] ?? null
    : null;

  const boardAccess = useQuery({
    queryKey: queryKeys.access.currentBoardAccess,
    queryFn: () => accessApi.getCurrentBoardAccess(),
    staleTime: 60_000,
  });
  const isAdmin = boardAccess.data?.isInstanceAdmin === true
    || (selectedCompanyId ? boardAccess.data?.memberships?.some(member => member.companyId === selectedCompanyId
      && member.status === "active" && (member.membershipRole === "owner" || member.membershipRole === "admin")) : false);

  async function refreshAfterChange() {
    await queryClient.invalidateQueries({ queryKey: OPEN_CONNECTOR_ACCOUNTS_KEY(gateway.id) });
    if (selectedCompanyId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tools.connections(selectedCompanyId), exact: true });
    }
    await queryClient.invalidateQueries({ queryKey: queryKeys.tools.aggregatorApps(gateway.id, userId), exact: true });
  }

  const disconnect = useMutation({
    mutationFn: (appId: string) => toolsApi.disconnectOpenConnectorConnection(gateway.id, appId),
    onSuccess: async () => {
      await refreshAfterChange();
      setSelectedAccountId(null);
      pushToast({ title: `${appName} account disconnected from the broker.`, tone: "success" });
    },
    onError: (error) => pushToast({ title: "Couldn't disconnect", body: describeError(error).body, tone: "error" }),
  });

  async function handleConnected() {
    await refreshAfterChange();
    setSelectedAccountId(null);
    onConnected();
  }

  if (!gatewayUsable) {
    return <OpenConnectorServiceConnect gateway={gateway} service={service} appName={appName}
      onClose={onClose} onConnected={handleConnected} onBack={onBack} resumeHref={resumeHref} />;
  }

  // No accounts bound yet: keep the S5b flow (authorization forms) without selector noise.
  if (accountsQuery.isPending && accounts.length === 0) {
    return <OpenConnectorServiceConnect gateway={gateway} service={service} appName={appName}
      onClose={onClose} onConnected={handleConnected} onBack={onBack} resumeHref={resumeHref} />;
  }

  return <div className="space-y-4">
    {aggregatorManagementUrl("open-connector",
      typeof gateway.config?.managementUrl === "string" ? gateway.config.managementUrl
        : typeof gateway.config?.url === "string" ? gateway.config.url : null) ? <div className="flex justify-end">
      <a className="text-xs text-primary underline-offset-4 hover:underline" href={aggregatorManagementUrl("open-connector",
        typeof gateway.config?.managementUrl === "string" ? gateway.config.managementUrl
          : typeof gateway.config?.url === "string" ? gateway.config.url : null) ?? undefined}
        target="_blank" rel="noopener noreferrer">Native Extended Service ↗</a>
    </div> : null}
    {userToken && userToken.state !== "not_a_member" ? <p className="text-xs text-muted-foreground">
      {userToken.state === "enrolled"
        ? "Your OpenConnector key is active — broker actions here run under your personal scope."
        : userToken.state === "waiting_credentials"
        ? "Your OpenConnector key is waiting for the broker administrator to finish configuration."
        : `Your OpenConnector key needs attention: ${userToken.lastError ?? "the last enrollment attempt failed"}. It retries automatically.`}
    </p> : null}
    {accounts.length > 0 ? <div className="space-y-2">
      <Label htmlFor="open-connector-service-account">{appName} account</Label>
      <select id="open-connector-service-account" value={selectedAccount?.id ?? "__new__"}
        onChange={event => setSelectedAccountId(event.target.value)}
        className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm", ANALYTICS_MASK_CLASS)}>
        {accounts.map(account => <option key={account.id ?? account.connectionName ?? ""} value={account.id ?? ""}>
          {openConnectorAccountName(account)} · {openConnectorAccountLabel(account.status)}
          {account.boundByUserId && userId && account.boundByUserId === userId ? " · you" : ""}
        </option>)}
        <option value="__new__">Connect a new account…</option>
      </select>
      {selectedAccount ? <div className="flex items-center justify-between gap-2 rounded-lg border border-border px-3 py-2">
        <div className="min-w-0">
          <p className={cn("truncate text-sm font-medium", ANALYTICS_MASK_CLASS)}>{openConnectorAccountName(selectedAccount)}</p>
          <p className="text-xs text-muted-foreground">
            {openConnectorAccountLabel(selectedAccount.status)}
            {selectedAccount.boundByUserId
              ? selectedAccount.boundByUserId === userId ? " · bound by you" : " · bound by another member"
              : " · bound outside Pilibala"}
          </p>
        </div>
        {(selectedAccount.boundByUserId && selectedAccount.boundByUserId === userId) || isAdmin ? <Button
          variant="outline" size="sm" disabled={disconnect.isPending}
          onClick={() => { if (selectedAccount.id) disconnect.mutate(selectedAccount.id); }}>
          {disconnect.isPending ? "Disconnecting…" : "Disconnect"}
        </Button> : null}
      </div> : null}
    </div> : <p role="status" className="text-sm text-muted-foreground">No {appName} accounts are bound on the broker yet. Connect one below.</p>}

    {connectNew || accounts.length === 0 ? <OpenConnectorServiceConnect
      gateway={gateway} service={service} appName={appName}
      onClose={onClose} onConnected={handleConnected}
      onBack={accounts.length > 0 ? () => setSelectedAccountId(null) : onBack}
      resumeHref={resumeHref} /> : null}

    {!connectNew && accounts.length > 0 ? <div className="flex items-center justify-end">
      <Button onClick={onClose}>Done</Button>
    </div> : null}

    {accountsQuery.isError && accounts.length === 0 ? <p role="alert" className="text-sm text-destructive">{describeError(accountsQuery.error).body}</p> : null}
    {disconnect.isError && accounts.length > 0 ? <p role="alert" className="text-sm text-destructive">{describeError(disconnect.error).body}</p> : null}
  </div>;
}
