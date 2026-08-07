// Configuration for the CPA token-leaderboard Slack reporter.
//
// Everything is environment-driven so the app can run anywhere (systemd,
// Docker, `deno run --env`). See `.env.example` for the full list and the
// Slack-app setup steps.

import { DEFAULT_IMPACT, type ImpactFactors } from "./impact.ts";

export type LeaderboardBy = "model" | "api_key" | "account";

export interface Config {
  /** Base URL of the CPA-Manager-Plus (Manager Server) instance. */
  cpaBaseUrl: string;
  /** CPA / CPAMP management key sent as `Authorization: Bearer <key>`. */
  cpaManagementKey: string;
  /** Reporting cadence in milliseconds. */
  intervalMs: number;
  /** Human-readable interval (the raw env value, for logs/messages). */
  intervalLabel: string;
  /** Dimension the leaderboard ranks. */
  leaderboardBy: LeaderboardBy;
  /** How many entries to report. */
  leaderboardSize: number;
  /** Fire one report immediately on start (useful for smoke tests). */
  reportOnStart: boolean;
  /** Per-token environmental-impact conversion factors. */
  impact: ImpactFactors;
  /** Slack delivery target. */
  slack: SlackConfig;
}

export type SlackConfig =
  | { mode: "webhook"; webhookUrl: string }
  | { mode: "bot"; botToken: string; channel: string };

export class ConfigError extends Error {
  constructor(public readonly problems: string[]) {
    super(`invalid configuration:\n  - ${problems.join("\n  - ")}`);
    this.name = "ConfigError";
  }
}

const LEADERBOARD_BY_KEYS = { model: true, api_key: true, account: true } as const;

/**
 * Parse a human duration such as `7d`, `1h`, `45m`, `30s`, `2h15m`, or a bare
 * number of seconds (`3600`). Returns milliseconds. Throws on invalid input.
 */
export function parseDuration(raw: string): number {
  const value = raw.trim();
  if (!value) throw new Error("empty duration");

  if (/^\d+$/.test(value)) {
    const seconds = Number(value);
    if (seconds <= 0) throw new Error(`duration "${raw}" must be positive`);
    return seconds * 1000;
  }

  const match = value.match(/^(?:(\d+)d)?(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
  if (!match || !match.slice(1).some((group) => group !== undefined)) {
    throw new Error(
      `invalid duration "${raw}" (expected e.g. 7d, 1h, 30m, 45s, 2h15m, or seconds)`,
    );
  }
  const [, d, h, m, s] = match;
  const total = (Number(d ?? 0) * 86_400_000) +
    (Number(h ?? 0) * 3_600_000) +
    (Number(m ?? 0) * 60_000) +
    (Number(s ?? 0) * 1000);
  if (total <= 0) throw new Error(`duration "${raw}" must be positive`);
  return total;
}

export function loadConfig(
  get: (key: string) => string | undefined = (key) => Deno.env.get(key),
): Config {
  const problems: string[] = [];
  const value = (key: string) => get(key) ?? "";

  const cpaBaseUrl = value("CPA_BASE_URL").trim();
  const cpaManagementKey = value("CPA_MANAGEMENT_KEY");
  const intervalRaw = value("REPORT_INTERVAL").trim();

  if (!cpaBaseUrl) problems.push("CPA_BASE_URL is required (Manager Server base URL)");
  if (!cpaManagementKey) problems.push("CPA_MANAGEMENT_KEY is required");

  let intervalMs = 0;
  if (!intervalRaw) {
    problems.push("REPORT_INTERVAL is required (e.g. 1h, 30m, 6h)");
  } else {
    try {
      intervalMs = parseDuration(intervalRaw);
    } catch (err) {
      problems.push(`REPORT_INTERVAL: ${(err as Error).message}`);
    }
  }
  if (intervalMs && intervalMs < 60_000) {
    problems.push("REPORT_INTERVAL must be at least 1m");
  }

  const byRaw = value("LEADERBOARD_BY") || "api_key";
  if (!(byRaw in LEADERBOARD_BY_KEYS)) {
    problems.push(`LEADERBOARD_BY must be one of: model, api_key, account (got "${byRaw}")`);
  }

  const sizeRaw = value("LEADERBOARD_SIZE") || "3";
  const size = Number(sizeRaw);
  if (!Number.isInteger(size) || size < 1 || size > 20) {
    problems.push(`LEADERBOARD_SIZE must be an integer 1..20 (got "${sizeRaw}")`);
  }

  const reportOnStart = value("REPORT_ON_START").toLowerCase() === "true";

  const impact: ImpactFactors = {
    kwhPerMillionTokens: optionalPositive(
      value("IMPACT_KWH_PER_M_TOKENS"),
      DEFAULT_IMPACT.kwhPerMillionTokens,
      "IMPACT_KWH_PER_M_TOKENS",
      problems,
    ),
    litersWaterPerKwh: optionalPositive(
      value("IMPACT_L_WATER_PER_KWH"),
      DEFAULT_IMPACT.litersWaterPerKwh,
      "IMPACT_L_WATER_PER_KWH",
      problems,
    ),
  };

  // Slack delivery: an incoming webhook is enough on its own; otherwise we
  // need a bot token plus the channel to post in.
  const webhookUrl = value("SLACK_WEBHOOK_URL").trim();
  const botToken = value("SLACK_BOT_TOKEN").trim();
  const channel = value("SLACK_CHANNEL").trim();

  let slack: SlackConfig;
  if (webhookUrl) {
    slack = { mode: "webhook", webhookUrl };
  } else if (botToken) {
    if (!channel) {
      problems.push("SLACK_CHANNEL is required when using SLACK_BOT_TOKEN");
    }
    slack = { mode: "bot", botToken, channel };
  } else {
    problems.push(
      "Slack delivery requires either SLACK_WEBHOOK_URL or SLACK_BOT_TOKEN (+ SLACK_CHANNEL)",
    );
    slack = { mode: "bot", botToken, channel };
  }

  if (problems.length) throw new ConfigError(problems);

  return {
    cpaBaseUrl: cpaBaseUrl.replace(/\/+$/, ""),
    cpaManagementKey,
    intervalMs,
    intervalLabel: intervalRaw,
    leaderboardBy: byRaw as LeaderboardBy,
    leaderboardSize: size,
    reportOnStart,
    impact,
    slack,
  };
}

function optionalPositive(
  raw: string,
  fallback: number,
  name: string,
  problems: string[],
): number {
  if (!raw) return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) {
    problems.push(`${name} must be a non-negative number (got "${raw}")`);
    return fallback;
  }
  return n;
}
