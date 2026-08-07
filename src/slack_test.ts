import { assertEquals, assertExists } from "@std/assert";
import { buildMessage } from "./slack.ts";
import type { LeaderboardResult } from "./cpa.ts";
import { DEFAULT_IMPACT } from "./impact.ts";

const NOW = 1_700_000_000_000;
const OPTS = { intervalLabel: "1h", instanceUrl: "http://cpa:18317", impact: DEFAULT_IMPACT };

function sampleResult(overrides: Partial<LeaderboardResult> = {}): LeaderboardResult {
  return {
    by: "model",
    fromMs: NOW - 3_600_000,
    toMs: NOW,
    generatedAtMs: NOW,
    entries: [
      { rank: 1, name: "claude", subtitle: "", totalTokens: 400_000 },
      { rank: 2, name: "gpt-4o", subtitle: "", totalTokens: 150_000 },
    ],
    totals: { totalTokens: 550_000 },
    ...overrides,
  };
}

interface Block {
  type: string;
  text?: { type: string; text: string };
  elements?: Array<{ type: string; text: string }>;
}

function textOf(block: Block): string {
  return block.text?.text ?? block.elements?.map((e) => e.text).join("\n") ?? "";
}

Deno.test("buildMessage renders tokens with energy + water and hides calls/cost", () => {
  const message = buildMessage(sampleResult(), OPTS);
  const blocks = message.blocks as Block[];

  const header = blocks.find((b) => b.type === "header");
  assertEquals(header?.text?.text, "🏆 Token Leaderboard");

  const body = blocks.map(textOf).join("\n");
  assertEquals(body.includes("🥇 *claude*"), true);
  assertEquals(body.includes("*400K tokens*"), true);
  assertEquals(body.includes("⚡"), true);
  assertEquals(body.includes("💧"), true);
  assertEquals(body.includes("550K tokens"), true); // totals
  assertEquals(body.includes("http://cpa:18317"), true); // source

  // Calls and currency must not appear anywhere.
  assertEquals(body.includes("calls"), false);
  assertEquals(body.includes("$"), false);

  assertEquals(message.text.includes("claude"), true);
  assertEquals(message.text.includes("1h"), true);
});

Deno.test("buildMessage shows an empty-state line when there are no entries", () => {
  const message = buildMessage(
    sampleResult({ entries: [], totals: { totalTokens: 0 } }),
    OPTS,
  );
  const body = (message.blocks as Block[]).map(textOf).join("\n");
  assertEquals(body.includes("No usage recorded"), true);
  assertExists(message.text.match(/no usage/i));
});
