// CPA token-leaderboard Slack reporter.
//
// On a configurable cadence it queries the CPA-Manager-Plus Manager Server
// for the usage in the just-elapsed window, ranks the top consumers, and posts
// a Block Kit message to Slack.
//
//   deno run --env --allow-env --allow-net main.ts          # scheduled
//   deno run --env --allow-env --allow-net main.ts --once    # single report (cron)

import { type Config, ConfigError, loadConfig } from "./src/config.ts";
import { CpaClient } from "./src/cpa.ts";
import { buildMessage, postToSlack } from "./src/slack.ts";

function log(message: string): void {
  console.log(`${new Date().toISOString()}  ${message}`);
}

function report(config: Config, client: CpaClient): Promise<void> {
  return runReport(config, client).catch((err) => {
    console.error(
      `${new Date().toISOString()}  report failed: ${
        err instanceof Error ? err.stack ?? err.message : err
      }`,
    );
  });
}

async function runReport(config: Config, client: CpaClient): Promise<void> {
  const toMs = Date.now();
  const fromMs = toMs - config.intervalMs;
  log(`querying ${config.leaderboardBy} leaderboard for the last ${config.intervalLabel}…`);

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
}

function scheduleAligned(config: Config, client: CpaClient): void {
  // Align ticks to UTC epoch boundaries of the interval (e.g. top of the hour
  // for an hourly report), so restarts do not drift the cadence.
  const now = Date.now();
  const next = Math.ceil(now / config.intervalMs) * config.intervalMs;
  const delay = next - now;
  setTimeout(() => {
    void report(config, client);
    setInterval(() => void report(config, client), config.intervalMs);
  }, delay);
  log(
    `next report at ${new Date(next).toISOString()} (in ${
      Math.round(delay / 1000)
    }s), then every ${config.intervalLabel}`,
  );
}

async function main(): Promise<void> {
  const once = Deno.args.includes("--once");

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
    `CPA token-leaderboard reporter started → ${target} · every ${config.intervalLabel} · top ${config.leaderboardSize} by tokens (${config.leaderboardBy})`,
  );

  if (once) {
    await report(config, client);
    Deno.exit(0);
  }

  if (config.reportOnStart) void report(config, client);
  scheduleAligned(config, client);

  const shutdown = (signal: string) => {
    log(`received ${signal}, exiting`);
    Deno.exit(0);
  };
  Deno.addSignalListener("SIGINT", () => shutdown("SIGINT"));
  Deno.addSignalListener("SIGTERM", () => shutdown("SIGTERM"));
}

if (import.meta.main) {
  await main();
}
