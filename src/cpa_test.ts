import { assertEquals, assertRejects } from "@std/assert";
import {
  type AnalyticsResponse,
  buildLeaderboard,
  CpaApiError,
  CpaClient,
  type FetchLike,
} from "./cpa.ts";

const NOW = 1_700_000_000_000;
const FROM = NOW - 3_600_000;

const analytics: AnalyticsResponse = {
  generated_at_ms: NOW,
  summary: { total_tokens: 600_000 },
  model_stats: [
    { model: "claude", total_tokens: 400_000 },
    { model: "gpt-4o", total_tokens: 150_000 },
    { model: "gemini", total_tokens: 50_000 },
  ],
  api_key_stats: [
    { api_key_hash: "abcdef0123456789", total_tokens: 500_000 },
    { api_key_hash: "0000000011112222", auth_label_snapshot: "Staging", total_tokens: 100_000 },
    { api_key_hash: "ffeeddccbbaa99887766", total_tokens: 1_000 },
  ],
  account_stats: [
    {
      id: "acc1",
      auth_label_snapshot: "Alice",
      account_snapshot: "alice@corp.com",
      total_tokens: 300_000,
    },
    { id: "acc2", account_snapshot: "bob@corp.com", total_tokens: 100_000 },
  ],
};

const baseOpts = {
  fromMs: FROM,
  toMs: NOW,
  generatedAtMs: NOW,
  aliases: new Map<string, string>(),
};

Deno.test("buildLeaderboard ranks by tokens and assigns ranks + totals", () => {
  const result = buildLeaderboard(analytics, { by: "model", size: 3, ...baseOpts });
  assertEquals(result.entries.map((e) => e.name), ["claude", "gpt-4o", "gemini"]);
  assertEquals(result.entries.map((e) => e.rank), [1, 2, 3]);
  assertEquals(result.entries[0].totalTokens, 400_000);
  assertEquals(result.totals, { totalTokens: 600_000 });
});

Deno.test("buildLeaderboard truncates to size", () => {
  const result = buildLeaderboard(analytics, { by: "model", size: 2, ...baseOpts });
  assertEquals(result.entries.length, 2);
  assertEquals(result.entries.map((e) => e.name), ["claude", "gpt-4o"]);
});

Deno.test("buildLeaderboard resolves API-key aliases and masks unknown hashes", () => {
  const result = buildLeaderboard(analytics, {
    by: "api_key",
    size: 3,
    fromMs: FROM,
    toMs: NOW,
    generatedAtMs: NOW,
    aliases: new Map([["abcdef0123456789", "Prod Key"]]),
  });
  assertEquals(result.entries[0].name, "Prod Key");
  assertEquals(result.entries[0].subtitle, "");
  assertEquals(result.entries[1].name, "Staging");
  assertEquals(result.entries[1].subtitle, "");
  // Unnamed key: masked hash becomes the name, no subtitle.
  assertEquals(result.entries[2].name, "ffee…7766");
  assertEquals(result.entries[2].subtitle, "");
});

Deno.test("buildLeaderboard falls back to account snapshot when no label", () => {
  const result = buildLeaderboard(analytics, { by: "account", size: 3, ...baseOpts });
  assertEquals(result.entries[0].name, "Alice");
  assertEquals(result.entries[0].subtitle, "alice@corp.com");
  assertEquals(result.entries[1].name, "bob@corp.com");
  assertEquals(result.entries[1].subtitle, "");
});

Deno.test("buildLeaderboard yields empty entries but keeps totals when no rows", () => {
  const result = buildLeaderboard(
    { generated_at_ms: NOW, summary: { total_tokens: 0 } },
    { by: "model", size: 3, ...baseOpts },
  );
  assertEquals(result.entries, []);
  assertEquals(result.totals, { totalTokens: 0 });
});

interface Captured {
  init?: { method?: string; headers?: Record<string, string>; body?: string };
}

function capturingFetch(responder: {
  analytics?: unknown;
  aliases?: unknown;
  status?: number;
}): { fetch: FetchLike; captured: Captured } {
  const captured: Captured = {};
  const fetch: FetchLike = (input, init) => {
    captured.init = init ?? {};
    const url = String(input);
    const method = init?.method ?? "GET";
    const status = responder.status ?? 200;
    if (status !== 200) return new Response("boom", { status });
    if (url.endsWith("/v0/management/monitoring/analytics") && method === "POST") {
      return new Response(JSON.stringify(responder.analytics ?? {}), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    if (url.endsWith("/v0/management/api-key-aliases") && method === "GET") {
      return new Response(JSON.stringify({ items: responder.aliases ?? [] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response("not found", { status: 404 });
  };
  return { fetch, captured };
}

Deno.test("CpaClient posts the right body and parses the response", async () => {
  const { fetch, captured } = capturingFetch({
    analytics,
    aliases: [{ apiKeyHash: "abcdef0123456789", alias: "Prod Key" }],
  });
  const client = new CpaClient("http://cpa:18317", "test-key", fetch);

  const result = await client.leaderboard(FROM, NOW, { by: "model", size: 2 });

  assertEquals(captured.init?.method, "POST");
  assertEquals(captured.init?.headers?.Authorization, "Bearer test-key");
  const body = JSON.parse(captured.init?.body ?? "{}") as {
    from_ms: number;
    to_ms: number;
    include: Record<string, boolean>;
  };
  assertEquals(body.from_ms, FROM);
  assertEquals(body.to_ms, NOW);
  assertEquals(body.include.model_stats, true);
  assertEquals(body.include.summary, true);
  assertEquals(result.entries.map((e) => e.name), ["claude", "gpt-4o"]);
});

Deno.test("CpaClient fetches aliases only for the api_key dimension", async () => {
  let aliasCalls = 0;
  const fetch: FetchLike = (input, init) => {
    const url = String(input);
    if (url.endsWith("/v0/management/monitoring/analytics") && (init?.method ?? "GET") === "POST") {
      return new Response(JSON.stringify(analytics), { status: 200 });
    }
    if (url.endsWith("/v0/management/api-key-aliases")) {
      aliasCalls++;
      return new Response(
        JSON.stringify({ items: [{ apiKeyHash: "abcdef0123456789", alias: "Prod Key" }] }),
        { status: 200 },
      );
    }
    return new Response("not found", { status: 404 });
  };
  const client = new CpaClient("http://cpa", "k", fetch);

  await client.leaderboard(FROM, NOW, { by: "model", size: 3 });
  assertEquals(aliasCalls, 0);

  const result = await client.leaderboard(FROM, NOW, { by: "api_key", size: 3 });
  assertEquals(aliasCalls, 1);
  assertEquals(result.entries[0].name, "Prod Key");
});

Deno.test("CpaClient surfaces non-2xx as CpaApiError", async () => {
  const { fetch } = capturingFetch({ status: 401 });
  const client = new CpaClient("http://cpa", "bad", fetch);
  await assertRejects(
    () => client.leaderboard(FROM, NOW, { by: "model", size: 3 }),
    CpaApiError,
  );
});
