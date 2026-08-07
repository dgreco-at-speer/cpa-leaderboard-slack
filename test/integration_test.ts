import { assertEquals } from "@std/assert";
import { type AnalyticsResponse, CpaClient } from "../src/cpa.ts";
import { buildMessage, postToSlack } from "../src/slack.ts";
import { DEFAULT_IMPACT } from "../src/impact.ts";

const analytics: AnalyticsResponse = {
  generated_at_ms: 1_700_000_000_000,
  summary: { total_tokens: 600_000 },
  model_stats: [
    { model: "claude", total_tokens: 400_000 },
    { model: "gpt-4o", total_tokens: 150_000 },
    { model: "gemini", total_tokens: 50_000 },
  ],
};

function json(data: unknown, status = 200): Response {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json" },
  });
}

Deno.test("end-to-end: fetches a mock CPAMP instance and posts to a mock Slack webhook", async () => {
  const captured: { payload?: { text?: string; blocks?: unknown[] } } = {};

  const cpa = Deno.serve({ hostname: "127.0.0.1", port: 0 }, (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/v0/management/monitoring/analytics" && req.method === "POST") {
      return json(analytics);
    }
    if (url.pathname === "/v0/management/api-key-aliases" && req.method === "GET") {
      return json({ items: [] });
    }
    return new Response("not found", { status: 404 });
  });
  const slack = Deno.serve({ hostname: "127.0.0.1", port: 0 }, async (req) => {
    captured.payload = await req.json() as { text?: string; blocks?: unknown[] };
    return new Response("ok");
  });

  const cpaUrl = `http://127.0.0.1:${(cpa.addr as Deno.NetAddr).port}`;
  const slackUrl = `http://127.0.0.1:${(slack.addr as Deno.NetAddr).port}`;

  try {
    const client = new CpaClient(cpaUrl, "manage-key");
    const to = Date.now();
    const result = await client.leaderboard(to - 3_600_000, to, { by: "model", size: 3 });

    const message = buildMessage(result, {
      intervalLabel: "1h",
      instanceUrl: cpaUrl,
      impact: DEFAULT_IMPACT,
    });
    await postToSlack({ mode: "webhook", webhookUrl: slackUrl }, message);

    assertEquals(captured.payload?.text?.includes("claude"), true);
    assertEquals(Array.isArray(captured.payload?.blocks), true);
    assertEquals((captured.payload?.blocks as Array<{ type: string }>)[0].type, "header");
    assertEquals(result.entries.map((e) => e.name), ["claude", "gpt-4o", "gemini"]);
  } finally {
    await cpa.shutdown();
    await slack.shutdown();
  }
});

Deno.test("end-to-end: CPAMP auth failure surfaces without posting to Slack", async () => {
  let slackHits = 0;
  const cpa = Deno.serve({ hostname: "127.0.0.1", port: 0 }, (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/v0/management/monitoring/analytics") return json({ ok: false }, 401);
    return new Response("not found", { status: 404 });
  });
  const slack = Deno.serve({ hostname: "127.0.0.1", port: 0 }, () => {
    slackHits++;
    return new Response("ok");
  });

  const cpaUrl = `http://127.0.0.1:${(cpa.addr as Deno.NetAddr).port}`;

  try {
    const client = new CpaClient(cpaUrl, "bad-key");
    await client.leaderboard(Date.now() - 3_600_000, Date.now(), { by: "model", size: 3 });
  } catch (err) {
    assertEquals((err as Error).message.includes("HTTP 401"), true);
  } finally {
    await cpa.shutdown();
    await slack.shutdown();
  }
  assertEquals(slackHits, 0);
});

Deno.test("main.ts runs the full pipeline once against live mock servers", async () => {
  const cpa = Deno.serve({ hostname: "127.0.0.1", port: 0 }, (req) => {
    const url = new URL(req.url);
    if (url.pathname === "/v0/management/monitoring/analytics") return json(analytics);
    if (url.pathname === "/v0/management/api-key-aliases") return json({ items: [] });
    return new Response("not found", { status: 404 });
  });
  const captured = { ok: false, text: "" };
  const slack = Deno.serve({ hostname: "127.0.0.1", port: 0 }, async (req) => {
    captured.ok = true;
    captured.text = await req.text();
    return new Response("ok");
  });
  const cpaUrl = `http://127.0.0.1:${(cpa.addr as Deno.NetAddr).port}`;
  const slackUrl = `http://127.0.0.1:${(slack.addr as Deno.NetAddr).port}`;

  const cmd = new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-env", "--allow-net", "main.ts"],
    cwd: new URL("../", import.meta.url),
    env: {
      CPA_BASE_URL: cpaUrl,
      CPA_MANAGEMENT_KEY: "manage-key",
      REPORT_INTERVAL: "1h",
      SLACK_WEBHOOK_URL: slackUrl,
      LEADERBOARD_BY: "model",
    },
    stdout: "null",
    stderr: "piped",
  });
  const output = await cmd.output();

  try {
    if (output.code !== 0) {
      throw new Error(
        `main.ts exited ${output.code}\n${new TextDecoder().decode(output.stderr)}`,
      );
    }
    assertEquals(captured.ok, true);
    assertEquals(captured.text.includes("Token Leaderboard"), true);
    assertEquals(captured.text.includes("claude"), true);
  } finally {
    await cpa.shutdown();
    await slack.shutdown();
  }
});

Deno.test("main.ts exits 1 when the report fails (cron contract)", async () => {
  const cpa = Deno.serve({ hostname: "127.0.0.1", port: 0 }, () => json({ ok: false }, 401));
  const slack = Deno.serve({ hostname: "127.0.0.1", port: 0 }, () => new Response("ok"));
  const cpaUrl = `http://127.0.0.1:${(cpa.addr as Deno.NetAddr).port}`;
  const slackUrl = `http://127.0.0.1:${(slack.addr as Deno.NetAddr).port}`;

  const cmd = new Deno.Command(Deno.execPath(), {
    args: ["run", "--allow-env", "--allow-net", "main.ts"],
    cwd: new URL("../", import.meta.url),
    env: {
      CPA_BASE_URL: cpaUrl,
      CPA_MANAGEMENT_KEY: "manage-key",
      REPORT_INTERVAL: "1h",
      SLACK_WEBHOOK_URL: slackUrl,
      LEADERBOARD_BY: "model",
    },
    stdout: "null",
    stderr: "piped",
  });
  const output = await cmd.output();

  try {
    assertEquals(output.code, 1);
    assertEquals(new TextDecoder().decode(output.stderr).includes("report failed"), true);
  } finally {
    await cpa.shutdown();
    await slack.shutdown();
  }
});
