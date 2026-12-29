import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { ConnectorBrokerEnrollmentSnapshot } from "@pilibalaai/shared";
import { connectorBrokerApi } from "@/api/connector-broker";
import { accessApi } from "@/api/access";
import { describeError } from "@/api/errors";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";

/**
 * AMB-519 G6 — Settings connector management entry for the self-hosted
 * OpenConnector Broker (class 2.3, admin-provisioned keys). Renders the
 * enrollment state and health, the operator controls from the AMB-502 S5a
 * routes, the broker console deep link (operator view — admins only, per the
 * review §2-R1), and the manual paste fallback that restores the gateway
 * connection when the automatic enrollment is stuck. The fallback is a
 * recovery entry, not the primary path: normal users stay zero-input.
 */

const enrollmentKey = (companyId: string) => ["connector-broker-enrollment", companyId] as const;

function stateBadge(state: ConnectorBrokerEnrollmentSnapshot, now: number) {
  if (state.paused) return <Badge variant="outline">Paused</Badge>;
  switch (state.state) {
    case "enrolled": return <Badge>Enrolled</Badge>;
    case "idle": return <Badge variant="outline">Not enrolled</Badge>;
    case "waiting_credentials": return <Badge variant="outline" className="border-border">Waiting for credentials</Badge>;
    case "error": {
      const retrying = state.nextAttemptAt ? new Date(state.nextAttemptAt).getTime() > now : false;
      return <Badge variant={retrying ? "secondary" : "destructive"}>{retrying ? "Retrying" : "Failed"}</Badge>;
    }
  }
}

function stateText(state: ConnectorBrokerEnrollmentSnapshot, now: number) {
  switch (state.state) {
    case "enrolled": return "The gateway connection is verified and shared with the company.";
    case "idle": return "The automatic enrollment has not run yet; it starts on the first connector browse.";
    case "waiting_credentials": return "Store the connector_broker_admin_token company secret (or set the instance env) to let the service enroll this company.";
    case "error": {
      const retrying = state.nextAttemptAt ? new Date(state.nextAttemptAt).getTime() > now : false;
      return retrying
        ? `Automatic retry scheduled for ${new Date(state.nextAttemptAt!).toLocaleString()}.`
        : "The last attempt failed; use Retry now or the manual restore below.";
    }
  }
}

export function OpenConnectorBrokerCard({ companyId }: { companyId: string }) {
  const access = useQuery({
    queryKey: queryKeys.access.currentBoardAccess,
    queryFn: () => accessApi.getCurrentBoardAccess(),
    staleTime: 30_000,
  });
  const canManage = access.data?.source === "local_implicit" || access.data?.isInstanceAdmin === true;
  const status = useQuery({
    queryKey: enrollmentKey(companyId),
    queryFn: () => connectorBrokerApi.status(companyId),
    enabled: canManage,
  });
  const queryClient = useQueryClient();
  const [now] = useState(() => Date.now());
  const [restoring, setRestoring] = useState(false);
  const [token, setToken] = useState("");
  const [mcpUrl, setMcpUrl] = useState("");
  const [actionError, setActionError] = useState<string | null>(null);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: enrollmentKey(companyId) });

  const op = useMutation({
    mutationFn: async (kind: "pause" | "resume" | "retry" | "rotate") => {
      setActionError(null);
      if (kind === "pause") await connectorBrokerApi.pause(companyId);
      else if (kind === "resume") await connectorBrokerApi.resume(companyId);
      else if (kind === "retry") await connectorBrokerApi.retry(companyId);
      else await connectorBrokerApi.rotate(companyId);
    },
    onSuccess: invalidate,
    onError: (error) => setActionError(describeError(error).body),
  });

  const restore = useMutation({
    mutationFn: async () => {
      setActionError(null);
      await connectorBrokerApi.manualRestore(companyId, {
        token,
        ...(mcpUrl.trim() ? { mcpUrl: mcpUrl.trim() } : {}),
      });
    },
    onSuccess: () => {
      setToken("");
      setMcpUrl("");
      setRestoring(false);
      return invalidate();
    },
    onError: (error) => setActionError(describeError(error).body),
  });

  if (!canManage) return null;

  const enrollment = status.data?.enrollment;
  const broker = status.data?.broker;
  const consoleUrl = broker?.ok ? new URL(broker.baseUrl).origin : null;
  const busy = op.isPending || restore.isPending;

  return <section className="space-y-3" aria-label="OpenConnector Broker management">
    <div className="flex flex-wrap items-center gap-2">
      <h2 className="text-sm font-semibold">OpenConnector Broker</h2>
      {enrollment ? stateBadge(enrollment, now) : null}
    </div>
    <p className="text-xs text-muted-foreground">
      The operator credential is used only for broker enrollment. Each active user receives a separate server-side scope; users authorize provider services from the Apps page.
    </p>
    {status.isLoading ? <p className="text-xs text-muted-foreground">Loading enrollment status…</p> : null}
    {status.isError ? <p className="text-xs text-destructive">{describeError(status.error).body}</p> : null}
    {enrollment ? <div className="space-y-1 text-xs text-muted-foreground">
      <p>{stateText(enrollment, now)}</p>
      {enrollment.state === "error" && enrollment.lastError ? <p className="break-words">{enrollment.lastError}</p> : null}
      {enrollment.consecutiveHealthFailures > 0 ? <p>{enrollment.consecutiveHealthFailures} consecutive connection health checks failed.</p> : null}
      {broker?.ok ? <p>Broker reachable · {broker.baseUrl}</p> : broker && !broker.ok ? <p className="text-destructive">Broker probe failed: {broker.error}</p> : null}
    </div> : null}
    {actionError ? <p className="text-xs text-destructive">{actionError}</p> : null}
    {enrollment ? <div className="flex flex-wrap items-center gap-2">
      {enrollment.paused
        ? <Button variant="outline" size="sm" disabled={busy} onClick={() => op.mutate("resume")}>Resume automatic enrollment</Button>
        : <Button variant="outline" size="sm" disabled={busy} onClick={() => op.mutate("pause")}>Pause automatic enrollment</Button>}
      <Button variant="outline" size="sm" disabled={busy} onClick={() => op.mutate("retry")}>Retry now</Button>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button variant="outline" size="sm" disabled={busy}>Rotate runtime token</Button>
        </AlertDialogTrigger>
        <AlertDialogContent className={ANALYTICS_MASK_CLASS}>
          <AlertDialogHeader>
            <AlertDialogTitle>Rotate the broker runtime token?</AlertDialogTitle>
            <AlertDialogDescription>
              The current scoped token is revoked and a fresh one is minted, and the gateway connection is rewritten with it. In-flight broker calls using the old token may fail until they retry.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={busy} onClick={(event) => { event.preventDefault(); op.mutate("rotate"); }}>Rotate token</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {consoleUrl ? <a href={consoleUrl} target="_blank" rel="noreferrer" className="text-xs text-primary underline-offset-4 hover:underline">Open broker console</a> : null}
    </div> : null}
    {enrollment ? <div className="border-t border-border pt-3">
      {restoring ? <form className="max-w-md space-y-2" onSubmit={(event) => { event.preventDefault(); restore.mutate(); }}>
        <div className="space-y-1">
          <Label htmlFor="connector-broker-token">Runtime token</Label>
          <Input id="connector-broker-token" type="password" autoComplete="off" required className={ANALYTICS_MASK_CLASS}
            value={token} onChange={(event) => setToken(event.target.value)} placeholder="oc_…" />
          <p className="text-xs text-muted-foreground">Create a runtime token in the broker console (Access tab) and paste it here.</p>
        </div>
        <div className="space-y-1">
          <Label htmlFor="connector-broker-url">Broker MCP URL <span className="font-normal text-muted-foreground">(optional)</span></Label>
          <Input id="connector-broker-url" autoComplete="off" className={ANALYTICS_MASK_CLASS}
            value={mcpUrl} onChange={(event) => setMcpUrl(event.target.value)} placeholder="Only when creating the gateway connection against a non-default broker" />
        </div>
        <div className="flex items-center gap-2">
          <Button type="submit" size="sm" disabled={busy || !token.trim()}>Restore gateway connection</Button>
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={() => { setRestoring(false); setActionError(null); }}>Cancel</Button>
        </div>
      </form> : <Button variant="ghost" size="sm" onClick={() => setRestoring(true)}>Manual restore…</Button>}
      <p className="mt-2 max-w-md text-xs text-muted-foreground">
        Recovery entry for a stuck automatic enrollment: paste a runtime token to build or repair the gateway connection. The automatic service takes over again once it can mint tokens.
      </p>
    </div> : null}
  </section>;
}
