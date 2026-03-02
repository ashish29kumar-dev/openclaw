/**
 * Canonical batch embedding poll/wait lifecycle for all providers.
 * USE THIS — do not write per-provider wait loops.
 * Handles state detection, timeout, error extraction, and configurable polling.
 * @see AGENTS.md "Batch embedding lifecycle" for project-level guidance.
 */

export type BatchLifecycleAdapter<TStatus> = {
  /** Provider name for error messages (e.g., "openai", "voyage", "gemini") */
  label: string;
  /** Fetch current batch status from the API */
  fetchStatus: () => Promise<TStatus>;
  /** Extract the state string from status (e.g., "completed", "SUCCEEDED") */
  resolveState: (status: TStatus) => string;
  /** Check if this state means the batch completed successfully */
  isCompleted: (state: string) => boolean;
  /** Check if this state means the batch failed terminally */
  isFailed: (state: string) => boolean;
  /** Extract the output file ID from a completed status */
  resolveOutputFileId: (status: TStatus) => string | undefined;
  /** Extract error detail from a failed status (optional, for enriched error messages) */
  resolveErrorDetail?: (status: TStatus) => Promise<string | undefined>;
};

export type WaitForBatchParams<TStatus> = {
  adapter: BatchLifecycleAdapter<TStatus>;
  batchId: string;
  wait: boolean;
  pollIntervalMs: number;
  timeoutMs: number;
  debug?: (message: string, data?: Record<string, unknown>) => void;
  /** If provided, used as the status on the first iteration (avoids an extra fetch) */
  initial?: TStatus;
};

export type WaitForBatchResult = {
  outputFileId: string;
};

/**
 * Shared poll/wait loop for batch embedding providers.
 *
 * All three providers (OpenAI, Voyage, Gemini) share this structure:
 *   1. Fetch status (or use initial)
 *   2. Extract state string
 *   3. If completed → extract output file ID → return
 *   4. If failed → extract error detail → throw
 *   5. If wait disabled → throw
 *   6. If timed out → throw
 *   7. Log + sleep + loop
 *
 * Provider differences are captured in the adapter record.
 */
export async function waitForBatch<TStatus>(
  params: WaitForBatchParams<TStatus>,
): Promise<WaitForBatchResult> {
  const { adapter, batchId, wait, pollIntervalMs, timeoutMs, debug } = params;
  const start = Date.now();
  // Use initial status on first iteration to avoid an extra network round-trip
  let current: TStatus | undefined = params.initial;

  while (true) {
    const status = current ?? (await adapter.fetchStatus());
    const state = adapter.resolveState(status);

    if (adapter.isCompleted(state)) {
      const outputFileId = adapter.resolveOutputFileId(status);
      if (!outputFileId) {
        throw new Error(`${adapter.label} batch ${batchId} completed without output file`);
      }
      return { outputFileId };
    }

    if (adapter.isFailed(state)) {
      const detail = adapter.resolveErrorDetail
        ? await adapter.resolveErrorDetail(status)
        : undefined;
      const suffix = detail ? `: ${detail}` : "";
      throw new Error(`${adapter.label} batch ${batchId} ${state}${suffix}`);
    }

    if (!wait) {
      throw new Error(`${adapter.label} batch ${batchId} still ${state}; wait disabled`);
    }

    if (Date.now() - start > timeoutMs) {
      throw new Error(`${adapter.label} batch ${batchId} timed out after ${timeoutMs}ms`);
    }

    debug?.(`${adapter.label} batch ${batchId} ${state}; waiting ${pollIntervalMs}ms`);
    await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));
    // Clear current so the next iteration fetches a fresh status
    current = undefined;
  }
}
