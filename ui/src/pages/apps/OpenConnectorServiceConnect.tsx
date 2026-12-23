import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { QRCodeSVG } from "qrcode.react";
import type {
  OpenConnectorAuthSetup,
  OpenConnectorCredentialField,
  ToolConnection,
} from "@pilibalaai/shared";
import { isToolConnectionAttentionHealth } from "@pilibalaai/shared";
import { toolsApi } from "@/api/tools";
import { useAccountIdentity } from "@/api/companies-query";
import { useCompany } from "@/context/CompanyContext";
import { queryKeys } from "@/lib/queryKeys";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useToast } from "@/context/ToastContext";
import { describeError } from "@/api/errors";
import { cn } from "@/lib/utils";
import { ANALYTICS_MASK_CLASS } from "@/lib/analytics/privacy";

/**
 * Per-service authorization against the self-hosted OpenConnector broker (S5b).
 *
 * The gateway connection carries the broker credential in the Pilibala vault; the
 * server proxies the broker's per-service REST surface with it. This panel renders
 * whatever the broker's `setup` discovery reports for the service:
 * - `oauth2`    → provider sign-in popup + connection-request polling;
 * - `api_key` / `custom_credential` → dynamic paste forms validated by the vendor
 *   at connect time (a wrong code never lands as a broken connection);
 * - `weixin_bot` additionally offers the iLink QR pairing (the paired bot token
 *   travels server-to-broker and is never shown in the browser).
 */

const OAUTH_POLL_MS = 2_000;
const PAIRING_POLL_MS = 2_000;

type FormState = { values: Record<string, string>; error: string | null; busy: boolean };
type OAuthPending = { authorizationUrl: string; connectionRequestId: string; openedDirectly: boolean };
type PairingPending = { pairingId: string; qrContent?: string };

const emptyForm = (): FormState => ({ values: {}, error: null, busy: false });

function fieldIsSecret(field: OpenConnectorCredentialField) {
  return field.secret === true || field.inputType === "password";
}

function authLabel(auth: OpenConnectorAuthSetup) {
  switch (auth.type) {
    case "oauth2": return "Sign in with the provider (OAuth)";
    case "api_key": return "Paste an API key or token";
    case "custom_credential": return auth.label ?? "Paste provider credentials";
    case "no_auth": return "No credentials needed";
  }
}

function AuthOptionPicker({ options, selected, onSelect, disabled }: {
  options: OpenConnectorAuthSetup[];
  selected: number;
  onSelect: (index: number) => void;
  disabled: boolean;
}) {
  if (options.length <= 1) return null;
  return <div className="space-y-2" role="radiogroup" aria-label="Authorization method">
    {options.map((auth, index) => (
      <button type="button" key={`${auth.type}-${index}`} role="radio" aria-checked={index === selected} disabled={disabled}
        onClick={() => onSelect(index)}
        className={cn("flex w-full items-center gap-3 rounded-lg border border-border px-4 py-3 text-left hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          index === selected && "border-primary bg-accent/50")}>
        <div className="min-w-0 flex-1">
          <div className="text-sm font-medium">{authLabel(auth)}</div>
          {auth.type === "custom_credential" && auth.description ? <div className="text-xs text-muted-foreground">{auth.description}</div> : null}
        </div>
        {index === selected ? <span className="text-xs text-muted-foreground">Selected</span> : null}
      </button>
    ))}
  </div>;
}

function CredentialFields({ fields, values, busy, onChange }: {
  fields: OpenConnectorCredentialField[];
  values: Record<string, string>;
  busy: boolean;
  onChange: (key: string, value: string) => void;
}) {
  return <div className="space-y-3">
    {fields.map(field => <div key={field.key} className="space-y-1.5">
      <Label htmlFor={`open-connector-field-${field.key}`}>
        {field.label}{field.required ? <span aria-hidden="true" className="text-destructive"> *</span> : null}
      </Label>
      <Input id={`open-connector-field-${field.key}`} type={fieldIsSecret(field) ? "password" : "text"}
        required={field.required} disabled={busy} autoComplete="off" placeholder={field.placeholder}
        className={cn(fieldIsSecret(field) && ANALYTICS_MASK_CLASS)}
        value={values[field.key] ?? ""} onChange={event => onChange(field.key, event.target.value)} />
      {field.description ? <p className="text-xs text-muted-foreground">{field.description}</p> : null}
    </div>)}
  </div>;
}

export function OpenConnectorServiceConnect({ gateway, service, appName, onConnected, onClose, onBack, resumeHref }: {
  gateway: ToolConnection;
  /** Broker service slug, e.g. `github`, `qq_mail`, `weixin_bot`. */
  service: string;
  appName: string;
  onConnected: () => void;
  onClose: () => void;
  onBack?: () => void;
  /** Deep link back into the gateway setup, offered when the saved gateway is not active. */
  resumeHref?: string;
}) {
  const queryClient = useQueryClient();
  const { userId, settled } = useAccountIdentity();
  const { selectedCompanyId } = useCompany();
  const { pushToast } = useToast();
  const gatewayUsable = gateway.status === "active" && gateway.enabled && !isToolConnectionAttentionHealth(gateway.healthStatus);

  const setup = useQuery({
    queryKey: ["tools", "open-connector", "setup", gateway.id, service],
    queryFn: () => toolsApi.openConnectorProviderSetup(gateway.id, service),
    enabled: gatewayUsable && settled,
  });
  const authOptions = useMemo(() => setup.data?.auth ?? [], [setup.data]);
  const [authIndex, setAuthIndex] = useState(0);
  const selectedAuth = authOptions[Math.min(authIndex, Math.max(authOptions.length - 1, 0))];
  useEffect(() => { setAuthIndex(0); }, [service, gateway.id]);
  const isWeixinBot = service === "weixin_bot";
  const [pairingMode, setPairingMode] = useState(isWeixinBot);

  const [form, setForm] = useState<FormState>(emptyForm);
  const [oauth, setOauth] = useState<OAuthPending | null>(null);
  const [pairing, setPairing] = useState<PairingPending | null>(null);
  // The verify code rides on the request, not the query key: typing must not poll,
  // and submitting re-fetches once with the entered code.
  const verifyCodeRef = useRef("");
  const [verifyCodeDraft, setVerifyCodeDraft] = useState("");

  // The broker reports the outcome of the provider round-trip on the connection request.
  const oauthPoll = useQuery({
    queryKey: ["tools", "open-connector", "connection-request", gateway.id, oauth?.connectionRequestId ?? ""],
    queryFn: () => toolsApi.openConnectorConnectionRequest(gateway.id, oauth!.connectionRequestId),
    enabled: Boolean(oauth),
    refetchInterval: oauth ? OAUTH_POLL_MS : false,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    const request = oauthPoll.data;
    if (!request) return;
    if (request.status === "connected") { finishConnected(); return; }
    if (request.status === "failed" || request.status === "expired") {
      setOauth(null);
      setForm(previous => ({ ...previous, error: request.errorMessage ?? `${appName} authorization did not complete. Start again.` }));
    }
    // "initiated" keeps polling.
  }, [oauthPoll.data]);

  // iLink pairing status: wait → scanned → (verify code?) → confirmed/expired.
  const pairingPoll = useQuery({
    queryKey: ["tools", "open-connector", "weixin-pairing", gateway.id, pairing?.pairingId ?? ""],
    queryFn: () => toolsApi.openConnectorWeixinPairingStatus(gateway.id, pairing!.pairingId, verifyCodeRef.current || undefined),
    enabled: Boolean(pairing?.pairingId),
    refetchInterval: pairing ? PAIRING_POLL_MS : false,
    refetchIntervalInBackground: false,
  });
  useEffect(() => {
    const state = pairingPoll.data;
    if (!state) return;
    if (state.status === "confirmed") { finishConnected(state.accountId ? ` (account ${state.accountId})` : ""); return; }
    if (state.status === "wait" || state.status === "scanned") return; // keep polling; UI shows the phase
    if (state.status === "need_verifycode") return; // the input below submits the code
    setPairing(null);
    setForm(previous => ({ ...previous, error: state.message ?? `${appName} pairing did not complete. Start again.` }));
  }, [pairingPoll.data]);

  async function finishConnected(suffix = "") {
    setOauth(null);
    setPairing(null);
    if (selectedCompanyId) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tools.connections(selectedCompanyId), exact: true });
    }
    if (gateway.id) {
      await queryClient.invalidateQueries({ queryKey: queryKeys.tools.aggregatorApps(gateway.id, userId), exact: true });
    }
    pushToast({ title: `${appName} is connected through the broker${suffix}.`, tone: "success" });
    onConnected();
  }

  function setError(message: string) {
    setForm(previous => ({ ...previous, error: message, busy: false }));
  }

  async function submitCredentials() {
    if (!selectedAuth || form.busy || !gatewayUsable) return;
    if (selectedAuth.type !== "api_key" && selectedAuth.type !== "custom_credential") return;
    const fields = selectedAuth.fields;
    const missing = fields.filter(field => field.required && !(form.values[field.key] ?? "").trim());
    if (missing.length > 0) { setError(`Enter ${missing.map(field => field.label).join(", ")}.`); return; }
    setForm(previous => ({ ...previous, busy: true, error: null }));
    try {
      if (selectedAuth.type === "api_key") {
        const apiKey = form.values[selectedAuth.fields[0]?.key ?? "apiKey"] ?? "";
        const extra: Record<string, string> = {};
        for (const field of selectedAuth.fields.slice(1)) extra[field.key] = form.values[field.key] ?? "";
        await toolsApi.connectOpenConnectorApiKey(gateway.id, service, { apiKey, ...(Object.keys(extra).length ? { extra } : {}) });
      } else {
        const values: Record<string, string> = {};
        for (const field of selectedAuth.fields) values[field.key] = form.values[field.key] ?? "";
        await toolsApi.connectOpenConnectorCustomCredential(gateway.id, service, { values });
      }
      await finishConnected();
    } catch (cause) {
      // Connect-time vendor validation failed (e.g. a wrong mail authorization code);
      // the broker rejects before creating anything, so the user can simply retry.
      setError(describeError(cause).body);
    }
  }

  async function startOauth() {
    if (form.busy || !gatewayUsable) return;
    setForm(previous => ({ ...previous, busy: true, error: null }));
    try {
      const started = await toolsApi.startOpenConnectorOAuth(gateway.id, service, {});
      const opened = window.open(started.authorizationUrl, "open-connector-oauth", "popup,width=680,height=760");
      setOauth({ authorizationUrl: started.authorizationUrl, connectionRequestId: started.connectionRequestId, openedDirectly: Boolean(opened) });
      setForm(previous => ({ ...previous, busy: false }));
    } catch (cause) {
      setError(describeError(cause).body);
    }
  }

  async function startPairing() {
    if (form.busy || !gatewayUsable) return;
    setForm(previous => ({ ...previous, busy: true, error: null }));
    try {
      const started = await toolsApi.startOpenConnectorWeixinPairing(gateway.id);
      verifyCodeRef.current = "";
      setVerifyCodeDraft("");
      setPairing({ pairingId: started.pairingId, qrContent: started.qrContent });
      setForm(previous => ({ ...previous, busy: false }));
    } catch (cause) {
      setError(describeError(cause).body);
    }
  }

  function submitVerifyCode() {
    if (!pairing) return;
    verifyCodeRef.current = verifyCodeDraft.trim();
    void pairingPoll.refetch();
  }

  if (!gatewayUsable) {
    return <div className="space-y-4">
      <p role="alert" className="text-sm text-destructive">The broker gateway connection is not active. Finish its setup before authorizing {appName}.</p>
      {resumeHref ? <Button asChild variant="outline" className="w-full"><a href={resumeHref}>Resume gateway setup</a></Button> : null}
      <div className="flex items-center justify-between gap-2">
        <Button variant="ghost" onClick={onBack ?? onClose}>{onBack ? "Back" : "Cancel"}</Button>
      </div>
    </div>;
  }

  if (setup.isPending) return <p role="status" className="text-sm text-muted-foreground">Loading {appName} authorization options…</p>;
  if (setup.isError) return <div className="space-y-3">
    <p role="alert" className="text-sm text-destructive">{describeError(setup.error).body}</p>
    <div className="flex items-center justify-between gap-2">
      <Button variant="ghost" onClick={onBack ?? onClose}>{onBack ? "Back" : "Cancel"}</Button>
      <Button variant="outline" onClick={() => void setup.refetch()}>Retry</Button>
    </div>
  </div>;

  return <div className="space-y-4">
    {isWeixinBot ? <div className="space-y-3">
      <div className="flex items-center gap-2 text-sm" role="tablist" aria-label="Pairing method">
        <button type="button" role="tab" aria-selected={pairingMode} className={cn("rounded-md px-2 py-1 text-xs", pairingMode ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")} onClick={() => { setPairingMode(true); setOauth(null); }}>Scan a QR code</button>
        <button type="button" role="tab" aria-selected={!pairingMode} className={cn("rounded-md px-2 py-1 text-xs", !pairingMode ? "bg-accent font-medium" : "text-muted-foreground hover:bg-accent")} onClick={() => { setPairingMode(false); setPairing(null); }}>Paste bot token manually</button>
      </div>
      {pairingMode ? <WeixinPairingPanel appName={appName} pairing={pairing} pairingState={pairingPoll.data} busy={form.busy}
        draft={verifyCodeDraft}
        onStart={() => void startPairing()} onVerifyCode={setVerifyCodeDraft} onSubmitVerifyCode={submitVerifyCode} />
      : null}
    </div> : null}

    {(!isWeixinBot || !pairingMode) && authOptions.length > 0 ? <>
      <AuthOptionPicker options={authOptions} selected={Math.min(authIndex, authOptions.length - 1)} onSelect={index => { setAuthIndex(index); setForm(emptyForm()); setOauth(null); }} disabled={form.busy} />
      {selectedAuth?.type === "oauth2" ? <div className="space-y-3">
        {oauth ? <div className="space-y-2">
          <p role="status" className="text-sm text-muted-foreground">
            {oauthPoll.data?.status === "initiated" ? `Finish the ${appName} sign-in in the opened window. This page continues automatically.` : `Continue to ${appName} to authorize the connection.`}
          </p>
          {!oauth.openedDirectly || oauthPoll.data?.status !== "initiated" ? <Button asChild variant="outline" className="w-full">
            <a href={oauth.authorizationUrl} target="_blank" rel="noopener noreferrer">Open {appName} sign-in</a>
          </Button> : null}
        </div> : null}
        {!oauth ? <Button className="w-full" disabled={form.busy} onClick={() => void startOauth()}>
          {form.busy ? "Starting…" : `Continue to ${appName} sign-in`}
        </Button> : null}
      </div> : null}
      {selectedAuth && (selectedAuth.type === "api_key" || selectedAuth.type === "custom_credential") ? <form className="space-y-3" onSubmit={event => { event.preventDefault(); void submitCredentials(); }}>
        <CredentialFields fields={selectedAuth.fields} values={form.values} busy={form.busy} onChange={(key, value) => setForm(previous => ({ ...previous, values: { ...previous.values, [key]: value } }))} />
        <Button type="submit" className="w-full" disabled={form.busy}>{form.busy ? "Validating…" : `Connect ${appName}`}</Button>
        <p className="text-xs text-muted-foreground">The broker validates these credentials with the vendor before saving — a rejected code leaves no broken connection.</p>
      </form> : null}
    </> : null}

    {form.error ? <p role="alert" className="text-sm text-destructive">{form.error}</p> : null}

    <div className="flex items-center justify-between gap-2">
      <Button variant="ghost" disabled={form.busy} onClick={onBack ?? onClose}>{onBack ? "Back" : "Cancel"}</Button>
    </div>
  </div>;
}

function WeixinPairingPanel({ appName, pairing, pairingState, busy, draft, onStart, onVerifyCode, onSubmitVerifyCode }: {
  appName: string;
  pairing: PairingPending | null;
  pairingState: { status: string; message?: string; accountId?: string } | undefined;
  busy: boolean;
  draft: string;
  onStart: () => void;
  onVerifyCode: (code: string) => void;
  onSubmitVerifyCode: () => void;
}) {
  const status = pairingState?.status;
  return <div className="space-y-3">
    {!pairing ? <>
      <p className="text-sm text-muted-foreground">Pair a personal WeChat account by scanning a QR code with WeChat. The paired token is stored on the broker and never shown here.</p>
      <Button className="w-full" disabled={busy} onClick={onStart}>{busy ? "Generating…" : `Show ${appName} QR code`}</Button>
    </> : <>
      {pairing.qrContent && (status === undefined || status === "wait" || status === "scanned") ? <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-background p-4">
        <QRCodeSVG value={pairing.qrContent} size={180} includeMargin data-testid="weixin-pairing-qr" />
        <p role="status" className="text-sm text-muted-foreground">
          {status === "scanned" ? "Scanned — confirm the pairing on your phone." : "Scan with WeChat, then confirm on your phone."}
        </p>
      </div> : null}
      {status === "need_verifycode" ? <form className="space-y-2" onSubmit={event => { event.preventDefault(); onSubmitVerifyCode(); }}>
        <Label htmlFor="weixin-verify-code">WeChat verification code</Label>
        <Input id="weixin-verify-code" value={draft} autoComplete="off" className={ANALYTICS_MASK_CLASS}
          onChange={event => onVerifyCode(event.target.value)} placeholder="Code shown in WeChat" />
        <Button type="submit" className="w-full">Continue pairing</Button>
      </form> : null}
      <Button variant="ghost" className="w-full" disabled={busy} onClick={onStart}>{status === "scanned" ? "Restart pairing" : "Generate a new QR code"}</Button>
    </>}
  </div>;
}
