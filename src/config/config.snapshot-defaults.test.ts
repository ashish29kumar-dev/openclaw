import fs from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { applyAllConfigDefaults } from "./defaults.js";
import { withTempHome } from "./home-env.test-harness.js";
import { createConfigIO } from "./io.js";

const silentLogger = { warn: () => {}, error: () => {} };

describe("config snapshot defaults pipeline", () => {
  it("applies compaction and context pruning defaults through the snapshot path (valid config)", async () => {
    await withTempHome("openclaw-snapshot-defaults-", async (home) => {
      const configPath = path.join(home, ".openclaw", "openclaw.json");
      await fs.mkdir(path.dirname(configPath), { recursive: true });
      // Config with no compaction or contextPruning set — and no Anthropic auth,
      // so contextPruning defaults only fire when auth is resolvable. Test the
      // structural guarantee: compaction.mode MUST always be set, regardless of auth.
      await fs.writeFile(
        configPath,
        JSON.stringify({ gateway: { mode: "local" } }, null, 2),
        "utf-8",
      );

      const io = createConfigIO({
        env: {},
        homedir: () => home,
        logger: silentLogger,
      });
      const snapshot = await io.readConfigFileSnapshot();
      expect(snapshot.valid).toBe(true);

      // compaction defaults apply unconditionally
      const compaction = (
        snapshot.config as { agents?: { defaults?: { compaction?: { mode?: string } } } }
      ).agents?.defaults?.compaction;
      expect(compaction?.mode).toBe("safeguard");
    });
  });

  it("applies compaction defaults through the no-file snapshot path", async () => {
    await withTempHome("openclaw-snapshot-nofile-defaults-", async (home) => {
      // Config file does NOT exist — exercises the empty-config branch
      const io = createConfigIO({
        env: {},
        homedir: () => home,
        logger: silentLogger,
      });
      const snapshot = await io.readConfigFileSnapshot();
      expect(snapshot.valid).toBe(true);

      const compaction = (
        snapshot.config as { agents?: { defaults?: { compaction?: { mode?: string } } } }
      ).agents?.defaults?.compaction;
      expect(compaction?.mode).toBe("safeguard");
    });
  });

  it("applyAllConfigDefaults applies all defaults in one call", () => {
    const result = applyAllConfigDefaults({});
    // messageDefaults
    expect(
      (result as { messages?: { ackReactionScope?: string } }).messages?.ackReactionScope,
    ).toBe("group-mentions");
    // compactionDefaults
    const compaction = (result as { agents?: { defaults?: { compaction?: { mode?: string } } } })
      .agents?.defaults?.compaction;
    expect(compaction?.mode).toBe("safeguard");
  });
});
