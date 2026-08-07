import { assertEquals, assertThrows } from "@std/assert";
import { ConfigError, loadConfig, parseDuration } from "./config.ts";

Deno.test("parseDuration parses bare seconds", () => {
  assertEquals(parseDuration("3600"), 3_600_000);
  assertEquals(parseDuration("45"), 45_000);
});

Deno.test("parseDuration parses d/h/m/s units", () => {
  assertEquals(parseDuration("7d"), 604_800_000);
  assertEquals(parseDuration("1d2h"), 93_600_000);
  assertEquals(parseDuration("1h"), 3_600_000);
  assertEquals(parseDuration("30m"), 1_800_000);
  assertEquals(parseDuration("45s"), 45_000);
  assertEquals(parseDuration("2h15m"), 8_100_000);
  assertEquals(parseDuration("1h30m20s"), 5_420_000);
});

Deno.test("parseDuration rejects invalid or non-positive input", () => {
  for (const bad of ["", "abc", "1x", "0", "0h0m", "-5"]) {
    assertThrows(() => parseDuration(bad), Error, undefined, `expected reject for "${bad}"`);
  }
});

function env(vars: Record<string, string>): (key: string) => string | undefined {
  return (key) => vars[key];
}

function captureError(fn: () => unknown): unknown {
  try {
    fn();
  } catch (err) {
    return err;
  }
  throw new Error("expected the call to throw");
}

Deno.test("loadConfig accepts a valid bot-token setup with default impact factors", () => {
  const cfg = loadConfig(env({
    CPA_BASE_URL: "http://host:18317/",
    CPA_MANAGEMENT_KEY: "secret",
    REPORT_INTERVAL: "1h",
    SLACK_BOT_TOKEN: "xoxb-abc",
    SLACK_CHANNEL: "#leaderboard",
  }));
  assertEquals(cfg.cpaBaseUrl, "http://host:18317");
  assertEquals(cfg.intervalMs, 3_600_000);
  assertEquals(cfg.leaderboardBy, "api_key");
  assertEquals(cfg.leaderboardSize, 3);
  assertEquals(cfg.impact, { kwhPerMillionTokens: 2, litersWaterPerKwh: 2 });
  assertEquals(cfg.slack, { mode: "bot", botToken: "xoxb-abc", channel: "#leaderboard" });
});

Deno.test("loadConfig accepts custom impact factors", () => {
  const cfg = loadConfig(env({
    CPA_BASE_URL: "http://h",
    CPA_MANAGEMENT_KEY: "k",
    REPORT_INTERVAL: "30m",
    SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/x",
    IMPACT_KWH_PER_M_TOKENS: "3.5",
    IMPACT_L_WATER_PER_KWH: "1.25",
  }));
  assertEquals(cfg.slack.mode, "webhook");
  assertEquals(cfg.impact, { kwhPerMillionTokens: 3.5, litersWaterPerKwh: 1.25 });
});

Deno.test("loadConfig aggregates every missing/invalid problem", () => {
  const err = captureError(() =>
    loadConfig(env({
      CPA_BASE_URL: "",
      REPORT_INTERVAL: "10s",
      LEADERBOARD_BY: "widget",
      LEADERBOARD_SIZE: "0",
      SLACK_BOT_TOKEN: "xoxb",
      // CPA_MANAGEMENT_KEY + SLACK_CHANNEL missing
    }))
  ) as ConfigError;
  assertEquals(err instanceof ConfigError, true);
  assertEquals(err.problems.length, 6);
});

Deno.test("loadConfig rejects a non-numeric impact factor", () => {
  const err = captureError(() =>
    loadConfig(env({
      CPA_BASE_URL: "http://h",
      CPA_MANAGEMENT_KEY: "k",
      REPORT_INTERVAL: "1h",
      SLACK_WEBHOOK_URL: "https://hooks.slack.com/services/x",
      IMPACT_KWH_PER_M_TOKENS: "lots",
    }))
  ) as ConfigError;
  assertEquals(err.problems.some((p) => p.includes("IMPACT_KWH_PER_M_TOKENS")), true);
});

Deno.test("loadConfig requires some Slack delivery target", () => {
  const err = captureError(() =>
    loadConfig(env({
      CPA_BASE_URL: "http://h",
      CPA_MANAGEMENT_KEY: "k",
      REPORT_INTERVAL: "1h",
    }))
  ) as ConfigError;
  assertEquals(err.problems.length, 1);
  assertEquals(err.problems[0].includes("Slack delivery"), true);
});
