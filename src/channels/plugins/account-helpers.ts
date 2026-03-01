import type { OpenClawConfig } from "../../config/config.js";
import { normalizeAccountId } from "../../routing/account-id.js";
import { listBoundAccountIds, resolveDefaultAgentBoundAccountId } from "../../routing/bindings.js";
import { DEFAULT_ACCOUNT_ID } from "../../routing/session-key.js";

export type AccountListHelpersOptions = {
  /**
   * When provided, `listAccountIds` includes the implicit "default" account
   * alongside named accounts if this callback returns true. This handles the
   * mixed-mode config pattern where a channel has both named accounts AND a
   * base-level token (e.g. `channels.discord.token` + `channels.discord.accounts`).
   *
   * Each channel implements its own check because token field names vary
   * (Telegram: `botToken`, Discord: `token`, etc.). A future standardization
   * of the channel config interface would eliminate the need for this callback.
   */
  hasBaseLevelToken?: (cfg: OpenClawConfig) => boolean;
};

/**
 * Canonical account listing and default resolution for all channels.
 * USE THIS — do not write per-channel account listing/default resolution.
 * Handles ID normalization, binding-aware default resolution, and sorted listing.
 * @see CLAUDE.md "Channel account listing" for project-level guidance.
 */
export function createAccountListHelpers(channelKey: string, options?: AccountListHelpersOptions) {
  function listConfiguredAccountIds(cfg: OpenClawConfig): string[] {
    const channel = cfg.channels?.[channelKey];
    const accounts = (channel as Record<string, unknown> | undefined)?.accounts;
    if (!accounts || typeof accounts !== "object") {
      return [];
    }
    // Use a lowercase-keyed set for deduplication only; return the lowercased form
    // so IDs are case-consistent for downstream comparisons. Do NOT apply full
    // normalizeAccountId() here — that would mangle characters like dots/spaces
    // in keys that downstream resolvers match by exact or case-insensitive lookup.
    const seen = new Set<string>();
    const ids: string[] = [];
    for (const key of Object.keys(accounts as Record<string, unknown>)) {
      if (!key) {
        continue;
      }
      const lower = key.toLowerCase();
      if (!seen.has(lower)) {
        seen.add(lower);
        ids.push(lower);
      }
    }
    return ids;
  }

  function listAccountIds(cfg: OpenClawConfig): string[] {
    // Only list configured accounts — do NOT merge bound IDs here.
    // Bindings that reference non-existent accounts produce a missing-token
    // error at runtime, which is the right failure mode.
    const configured = listConfiguredAccountIds(cfg);
    if (configured.length === 0) {
      return [DEFAULT_ACCOUNT_ID];
    }
    // When named accounts exist and a base-level token is available,
    // include the implicit "default" account alongside named ones.
    if (options?.hasBaseLevelToken?.(cfg)) {
      const ids = new Set(configured);
      ids.add(DEFAULT_ACCOUNT_ID);
      return Array.from(ids).toSorted((a, b) => a.localeCompare(b));
    }
    return configured.toSorted((a, b) => a.localeCompare(b));
  }

  function resolveDefaultAccountId(cfg: OpenClawConfig): string {
    // Validate bindings against the full account list (includes implicit
    // "default" from hasBaseLevelToken when applicable). This handles:
    // - no named accounts → ["default"] → only "default" binding is valid
    // - named accounts only → ["alpha", "beta"] → phantom bindings rejected
    // - mixed mode (hasBaseLevelToken) → ["alpha", "default"] → both are valid
    const ids = listAccountIds(cfg);
    const boundDefault = resolveDefaultAgentBoundAccountId(cfg, channelKey);
    if (boundDefault) {
      // Normalize both sides: IDs may be lowercased raw keys (e.g. "my.bot"),
      // while boundDefault is fully normalized (e.g. "my-bot"). Return the
      // configured key (not the normalized form) so downstream resolvers like
      // resolveAccountEntry() can find the original config entry.
      const match = ids.find((id) => normalizeAccountId(id) === boundDefault);
      if (match) {
        return match;
      }
      // Bound account is not valid for this config — fall through.
    }
    if (ids.includes(DEFAULT_ACCOUNT_ID)) {
      return DEFAULT_ACCOUNT_ID;
    }
    return ids[0] ?? DEFAULT_ACCOUNT_ID;
  }

  /**
   * Returns warning messages for any binding that references an account not
   * present in `channels.<channelKey>.accounts`. This is a diagnostic helper
   * for surfacing misconfigured bindings; it does not block normal operation.
   */
  function validateBoundAccountIds(cfg: OpenClawConfig): string[] {
    // If no named accounts are configured, bindings reference the implicit
    // "default" account — nothing to warn about.
    if (listConfiguredAccountIds(cfg).length === 0) {
      return [];
    }
    // Validate against the full account list (includes implicit "default"
    // from hasBaseLevelToken). Normalize for comparison — raw keys may
    // contain dots/spaces that full normalization replaces with dashes.
    const known = new Set(listAccountIds(cfg).map((id) => normalizeAccountId(id)));
    const warnings: string[] = [];
    for (const boundId of listBoundAccountIds(cfg, channelKey)) {
      if (!known.has(boundId)) {
        warnings.push(
          `Binding references account "${boundId}" for channel "${channelKey}", but no such account is configured. ` +
            `This will cause a missing-token error at runtime.`,
        );
      }
    }
    return warnings;
  }

  return {
    listConfiguredAccountIds,
    listAccountIds,
    resolveDefaultAccountId,
    validateBoundAccountIds,
  };
}
