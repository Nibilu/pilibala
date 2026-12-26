import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import type { ToolConnection } from "@pilibalaai/shared";
import { OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT, OPEN_CONNECTOR_SERVICE_OWNERSHIPS, type OpenConnectorServiceOwnership } from "@pilibalaai/shared";
import { AGGREGATOR_NAMES, aggregatorManagementUrl, isAppAggregator } from "@pilibalaai/shared/aggregator-apps";
import type { AggregatorAppCatalogEntry } from "@pilibalaai/shared/aggregator-app-catalog";
import { toolsApi } from "@/api/tools";
import { useAccountIdentity } from "@/api/companies-query";
import { accessApi } from "@/api/access";
import { connectionTypeLabel } from "./connection-identity";
import { queryKeys } from "@/lib/queryKeys";
import { Link } from "@/lib/router";
import { QueryErrorState, useQueryView } from "@/components/QueryView";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";
import { cn } from "@/lib/utils";

export function AggregatorAppManager({ app, connections, initialConnectionId, onClose }: {
  app: AggregatorAppCatalogEntry; connections: ToolConnection[]; initialConnectionId?: string; onClose: () => void;
}) {
  const [connectionId, setConnectionId] = useState(initialConnectionId ?? connections[0]?.id ?? "");
  const connection = connections.find(candidate => candidate.id === connectionId);
  const provider = connection?.config?.sourceTemplateKey;
  return <Dialog open onOpenChange={open => { if (!open) onClose(); }}><DialogContent className={ANALYTICS_MASK_CLASS}>
    <DialogHeader><DialogTitle>Manage {app.name}</DialogTitle>
      <DialogDescription>Accounts and sign-in are managed in {isAppAggregator(provider) ? AGGREGATOR_NAMES[provider] : "the provider"}.</DialogDescription>
    </DialogHeader>
    {connections.length > 1 ? <div className="space-y-2"><Label htmlFor="manage-aggregator-gateway">Connection</Label>
      <select id="manage-aggregator-gateway" className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm", ANALYTICS_MASK_CLASS)} value={connectionId} onChange={event => setConnectionId(event.target.value)}>
        {connections.map(candidate => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
      </select></div> : null}
    {connection ? <AccountObservations key={connection.id} app={app} connection={connection} onClose={onClose} /> : <p role="alert">This connection is no longer available.</p>}
  </DialogContent></Dialog>;
}

function AccountObservations({ app, connection, onClose }: { app: AggregatorAppCatalogEntry; connection: ToolConnection; onClose: () => void }) {
  const queries = useQueryClient();
  const { userId, settled } = useAccountIdentity();
  const key = queryKeys.tools.aggregatorApps(connection.id, userId);
  const query = useQuery({ queryKey: key, enabled: settled, queryFn: () => toolsApi.listAggregatorApps(connection.id), refetchInterval: query => query.state.data?.sync.status === "syncing" ? 1500 : false });
  const queryView = useQueryView(query);
  const snapshots = (settled ? query.data?.apps : undefined)?.filter(snapshot => snapshot.appSlug === app.slug) ?? [];
  const accounts = snapshots.flatMap(snapshot => snapshot.accounts.map(account => ({ account, snapshot })));
  const refresh = useMutation({ mutationFn: async () => { const result = await toolsApi.refreshAggregatorApps(connection.id, snapshots.map(snapshot => snapshot.toolkit)); queries.setQueryData(key, result); } });
  const provider = query.data?.provider;
  // Broker service slug: open-connector app slugs are prefixed (`open-connector:<connectionId>:<service>`),
  // while the ownership marking is keyed by the bare broker service (e.g. `gmail`).
  const brokerService = app.slug.startsWith("open-connector:") ? app.slug.split(":").at(-1) ?? null : app.slug;
  const name = provider ? AGGREGATOR_NAMES[provider] : "provider";
  const managementUrl = provider ? aggregatorManagementUrl(provider, accounts[0]?.account.managementUrl ?? (typeof connection.config?.managementUrl === "string" ? connection.config?.managementUrl : null)) : null;
  return <>
    {queryView.kind === "error" ? <QueryErrorState error={query.error} action={`load ${name} accounts`} onRetry={queryView.retry} retrying={queryView.isFetching} /> : null}
    {refresh.error || query.data?.sync.status === "error" ? <p role="alert" className="text-sm text-destructive">Couldn’t check {name}. Last known accounts are shown.</p> : null}
    {query.isLoading || queryView.kind === "reconnecting" ? <p role="status" className="text-sm text-muted-foreground">Loading accounts…</p> : accounts.length ? <div className="divide-y divide-border">
      {accounts.map(({ account, snapshot }) => <div key={`${snapshot.toolkit}:${account.id}`} className="py-3">
        <p className={cn("text-sm font-medium", ANALYTICS_MASK_CLASS)}>{account.alias || `${app.name} account`}</p>
        <p className="text-xs text-muted-foreground">{snapshot.freshness === "stale" || snapshot.errorAt || Date.now() - new Date(snapshot.checkedAt).getTime() > 5 * 60_000 || account.status === "UNVERIFIED" ? "Not verified" : account.status === "ACTIVE" ? "Connected" : account.status === "INITIATED" ? "Waiting for sign-in" : "Needs sign-in"}</p>
        {provider === "open-connector" ? <p className="text-xs text-muted-foreground">Bound by {account.boundByLabel ?? "unknown (system migration)"} · {connectionTypeLabel(connection.credentialPolicy)}</p> : null}
      </div>)}
    </div> : <p className="text-sm text-muted-foreground">{query.data?.discovery.message ?? `No connected ${app.name} accounts.`}</p>}
    <p className="text-xs text-muted-foreground">Via <Link to={`/apps/${connection.id}/permissions`} onClick={onClose} className={cn("underline underline-offset-2", ANALYTICS_MASK_CLASS)}>“{connection.name}”</Link></p>
    {provider === "open-connector" && brokerService ? <ServiceOwnershipControl service={brokerService} connection={connection} invalidatedKeys={[key]} /> : null}
    <DialogFooter className="sm:justify-between"><Button variant="ghost" onClick={onClose}>Close</Button><div className="flex flex-wrap items-center gap-2">
      <Button variant="ghost" disabled={!settled || refresh.isPending || query.data?.discovery.availability !== "available"} onClick={() => refresh.mutate()}>Refresh</Button>
      {managementUrl ? <Button asChild><a href={managementUrl} target="_blank" rel="noopener noreferrer">Open in {name}<ExternalLink className="size-4" /></a></Button> : null}
    </div></DialogFooter>
  </>;
}

const OWNERSHIP_LABELS: Record<OpenConnectorServiceOwnership, string> = {
  per_user: "Personal (default)",
  shared: "Company shared",
  everyone: "Everyone",
};

/**
 * AMB-517 G2 — admin-only ownership marking for a broker service. The marking
 * governs visibility and where future binds land; it never moves an existing
 * broker connection (its scope is fixed), so switching a service to personal
 * asks members to re-connect rather than transferring bindings.
 */
function ServiceOwnershipControl({ service, connection, invalidatedKeys }: {
  /** Bare broker service slug (e.g. `gmail`) the ownership marking is keyed by. */
  service: string; connection: ToolConnection; invalidatedKeys: readonly (readonly unknown[])[];
}) {
  const queries = useQueryClient();
  const access = useQuery({
    queryKey: queryKeys.access.currentBoardAccess,
    queryFn: () => accessApi.getCurrentBoardAccess(),
    staleTime: 30_000,
  });
  const canManage = access.data?.source === "local_implicit" || access.data?.isInstanceAdmin === true;
  const ownershipQuery = useQuery({
    queryKey: ["open-connector-service-ownership", connection.id],
    queryFn: () => toolsApi.openConnectorServiceOwnership(connection.id),
    enabled: canManage,
  });
  const [savedOwnership, setSavedOwnership] = useState<OpenConnectorServiceOwnership | null>(null);
  const current = savedOwnership ?? ownershipQuery.data?.serviceOwnership?.[service] ?? ownershipQuery.data?.default ?? OPEN_CONNECTOR_SERVICE_OWNERSHIP_DEFAULT;
  const save = useMutation({
    mutationFn: async (ownership: OpenConnectorServiceOwnership) => {
      const result = await toolsApi.setOpenConnectorServiceOwnership(connection.id, service, ownership);
      setSavedOwnership(ownership);
      for (const key of invalidatedKeys) queries.invalidateQueries({ queryKey: key });
    },
  });
  if (!canManage || ownershipQuery.isError) return null;
  return <div className="space-y-1 border-t border-border pt-3">
    <Label htmlFor="broker-service-ownership">Ownership</Label>
    <select
      id="broker-service-ownership"
      className={cn("h-9 w-full rounded-md border border-input bg-background px-3 text-sm", ANALYTICS_MASK_CLASS)}
      value={current}
      disabled={save.isPending}
      onChange={event => save.mutate(event.target.value as OpenConnectorServiceOwnership)}
    >
      {OPEN_CONNECTOR_SERVICE_OWNERSHIPS.map(ownership => (
        <option key={ownership} value={ownership}>{OWNERSHIP_LABELS[ownership]}</option>
      ))}
    </select>
    <p className="text-xs text-muted-foreground">
      Personal shows a binding only to its binder; company shared shows it to everyone. Broker connections keep
      their scope: marking a service personal does not move existing bindings — each member re-connects
      (re-authorizes) under their own account.
    </p>
    {save.error ? <p role="alert" className="text-sm text-destructive">Couldn’t save the ownership change. Try again.</p> : null}
  </div>;
}
