// CPA token-leaderboard Slack reporter — one-shot.
//
// Queries the CPA-Manager-Plus Manager Server for usage over the preceding
// look-back window, ranks the top consumers, and posts a Block Kit message to
// Slack. Runs once and exits: 0 on success, 1 on failure. Drive it from cron,
// a systemd timer, or a scheduled container run — do not run it as a
// long-lived service.
//
//   deno run --env --allow-env --allow-net main.ts

import { type Config, ConfigError, loadConfig } from "./src/config.ts";
import { CpaClient } from "./src/cpa.ts";
import { buildMessage, postToSlack } from "./src/slack.ts";

function log(message: string): void {
  console.log(`${new Date().toISOString()}  ${message}`);
}

/** Run one report; returns whether it succeeded, so main can set the exit code. */
async function runReport(config: Config, client: CpaClient): Promise<boolean> {
  try {
    const toMs = Date.now();
    const fromMs = toMs - config.intervalMs;
    log(
      `querying ${config.leaderboardBy} leaderboard for the last ${config.intervalLabel}…`,
    );

    const result = await client.leaderboard(fromMs, toMs, {
      by: config.leaderboardBy,
      size: config.leaderboardSize,
    });

    const message = buildMessage(result, {
      intervalLabel: config.intervalLabel,
      instanceUrl: config.cpaBaseUrl,
      impact: config.impact,
    });
    await postToSlack(config.slack, message);

    const top = result.entries[0];
    const highlight = top
      ? `; #1 ${top.name} (${top.totalTokens.toLocaleString("en-US")} tokens)`
      : "";
    log(
      `posted ${result.entries.length} entr${
        result.entries.length === 1 ? "y" : "ies"
      } to Slack${highlight}`,
    );
    return true;
  } catch (err) {
    console.error(
      `${new Date().toISOString()}  report failed: ${
        err instanceof Error ? err.stack ?? err.message : err
      }`,
    );
    return false;
  }
}

async function main(): Promise<void> {
  let config: Config;
  try {
    config = loadConfig();
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(err.message);
      Deno.exit(1);
    }
    throw err;
  }

  const client = new CpaClient(config.cpaBaseUrl, config.cpaManagementKey);
  const target = config.slack.mode === "webhook" ? "webhook" : `#${config.slack.channel}`;
  log(
    `CPA token-leaderboard reporter → ${target} · past ${config.intervalLabel} · top ${config.leaderboardSize} by tokens (${config.leaderboardBy})`,
  );

  const ok = await runReport(config, client);
  Deno.exit(ok ? 0 : 1);
}

if (import.meta.main) {
  await main();
}
