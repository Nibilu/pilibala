/**
 * Provider↔model pair guard at the persistence boundary.
 *
 * Truth hierarchy for "which provider serves which model":
 * 1. The provider's LIVE model catalog, requested through the adapter's
 *    base_url with the protocol-appropriate auth (openai-compatible Bearer,
 *    anthropic x-api-key, ...) — `providers.ts` discovery.
 * 2. The user's explicit (provider, model) pair in adapterConfig.
 *
 * Static sources are NOT truth and must never gate a pair:
 * - `~/.hermes/config.yaml` `model:` is a bootstrap default; effective state
 *   lives in Hermes's session DB and auth.json credential pool.
 * - `custom_providers.models` are cached discovery snapshots (stale).
 * - Model-name prefix hints conflate vendor namespaces with provider identity
 *   (`deepseek-ai/*` is served by NVIDIA NIM and by any router alike).
 *
 * Semantics: reject ONLY on positive mismatch evidence (the provider's live
 * catalog explicitly excludes the model, or the registry positively does not
 * know the provider). Discovery degradation (no credential, timeout, HTTP
 * error, empty catalog) degrades OPEN — availability never depends on
 * discovery succeeding.
 */

export interface HermesProviderEntryLike {
  name: string;
}

export interface HermesModelListResultLike {
  provider: string;
  models: string[];
  discovered: boolean;
  reason?: string;
}

export interface HermesModelPairDeps {
  listProviders?: () => Promise<HermesProviderEntryLike[]>;
  listProviderModels?: (provider: string) => Promise<HermesModelListResultLike>;
  detectModel?: () => Promise<{ model: string } | null>;
  /**
   * The agent's persisted adapter config before this write, when the caller is
   * updating an existing agent (null/omitted on create and draft paths). A
   * (provider, model) pair identical to the prior pair is grandfathered:
   * this guard rejects NEW incoherent pairs at the write boundary, so an
   * unrelated edit — a runtime/harness toggle, an env binding — must not be
   * blocked by a stored pair that predates the guard (AMB-392). Any change to
   * either side of the pair re-enables full validation.
   */
  priorConfig?: Record<string, unknown> | null;
  /**
   * True when a managed AI connection owns the provider side at run time (the
   * server's connection projection overrides the stored provider, and the
   * server strips it before this guard runs). The connection's own catalog —
   * validated server-side by validateManagedAgentBinding — is then the
   * pair's truth, so the NATIVE pair rules below (orphan model, unknown
   * provider, live catalog) must not gate the write: under a binding, a
   * connection-scoped model such as `glm-5.3-flash` is a complete pair, not
   * an orphan, even though it is not the host Hermes default.
   */
  managedAiBinding?: boolean;
}

function configString(value: unknown): string {
  return typeof value === "string" ? value.trim() : "";
}

export async function validateHermesAdapterConfig(
  config: Record<string, unknown>,
  deps: HermesModelPairDeps = {},
): Promise<void> {
  const provider = configString(config.provider);
  const model = configString(config.model);
  if (provider === "auto") return;

  // A managed AI connection owns the provider side at run time: its own
  // catalog is the pair's truth (validated by the server's
  // validateManagedAgentBinding), and the connection projection overrides the
  // stored provider at execution. The native rules below judge the HOST
  // Hermes routing and would misjudge every connection-scoped model as an
  // orphan ("Model X is set without a provider") — blocking exactly the
  // connection switches and model updates the binding flow exists for.
  if (deps.managedAiBinding) return;

  // Grandfather an unchanged pair (AMB-392): this guard rejects NEW incoherent
  // pairs at the write boundary. When the write keeps the stored (provider,
  // model) pair — e.g. the user only toggled a runtime/harness option — the
  // pair predates this write and must not block it. Legacy `auto` and the
  // modern empty selection mean the same inherited-host behavior, so an
  // `auto`→empty rewrite of an unchanged pair still counts as unchanged.
  const priorProvider = configString(deps.priorConfig?.provider);
  const priorModel = configString(deps.priorConfig?.model);
  if (provider === (priorProvider === "auto" ? "" : priorProvider) && model === priorModel) return;

  // Default-path invariant: with no explicit provider the ONLY model Hermes
  // can resolve is the host config's own default. Hermes keeps a slash-form
  // model id whole (hermes_cli parse_model_input never splits on "/") and
  // falls back to whatever provider its host state holds, so an orphan model
  // — provider empty, model ≠ host default — silently mis-routes to the wrong
  // endpoint and 404s (AMB-326 T0). Reject the orphan at the write boundary
  // instead of mis-routing at run time.
  if (!provider && model) {
    const detected = deps.detectModel
      ? await deps.detectModel().catch(() => null)
      : await import("./detect-model.js")
          .then((m) => m.detectModel())
          .catch(() => null);
    if (detected?.model && model !== detected.model) {
      throw new Error(
        `Model "${model}" is set without a provider. With "Default (Hermes config)" only the host default model "${detected.model}" can resolve — pick the model's provider in the setup catalog, or clear the model to follow the host default.`,
      );
    }
    return;
  }

  // A pair is only enforceable when BOTH sides are explicit. Model-only (or
  // provider-only) configs delegate to Hermes's own native resolution of its
  // host default — Pilibala must not guess, and must not block the
  // "Default (Hermes config)" setup path.
  if (!provider || !model) return;

  const listProviders = deps.listProviders ?? (async () => {
    const { listHermesProviders } = await import("./providers.js");
    return listHermesProviders();
  });
  const listProviderModels = deps.listProviderModels ?? (async (p: string) => {
    const { listHermesProviderModels } = await import("./providers.js");
    return listHermesProviderModels(p);
  });

  const entries = await listProviders().catch(() => [] as HermesProviderEntryLike[]);
  // Provider names arrive in two casings: the registry/config entry (e.g.
  // "Riceapis") and config.yaml's current-provider value (e.g. "riceapis").
  const wantedProvider = provider.toLowerCase();
  if (entries.length > 0 && !entries.some((entry) => entry.name.toLowerCase() === wantedProvider)) {
    throw new Error(
      `Unknown model provider "${provider}". Pick a provider from the setup catalog — Pilibala keeps the provider/model pair validated end to end.`,
    );
  }

  const result = await listProviderModels(provider).catch(() => null);
  if (!result || !result.discovered) return; // degrade open (no credential / timeout / http error / empty catalog)
  if (!result.models.includes(model)) {
    throw new Error(
      `Model "${model}" is not served by provider "${provider}" (live catalog, ${result.models.length} models). Re-select the model for this provider — switching the model must keep the current provider.`,
    );
  }
}
