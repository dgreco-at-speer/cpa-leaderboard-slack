// Slack Block Kit message construction and delivery.
//
// Two delivery modes (see config.ts):
//   - bot token: chat.postMessage to a configured channel
//   - incoming webhook: post to the webhook URL (channel bound to the hook)

import type { SlackConfig } from "./config.ts";
import type { LeaderboardResult } from "./cpa.ts";
import type { ImpactFactors } from "./impact.ts";
import {
  formatEnergy,
  formatPeriod,
  formatTimestamp,
  formatTokens,
  formatWater,
} from "./format.ts";
import { tokenImpact } from "./impact.ts";

export interface SlackMessage {
  /** Plain-text fallback shown in notifications. */
  text: string;
  /** Block Kit payload. */
  blocks: unknown[];
}

export interface MessageOptions {
  intervalLabel: string;
  instanceUrl: string;
  timeZone?: string;
  impact: ImpactFactors;
}

const MEDALS = ["🥇", "🥈", "🥉"];

function rankBadge(rank: number): string {
  return MEDALS[rank - 1] ?? `*#${rank}*`;
}

function dimensionLabel(by: LeaderboardResult["by"]): string {
  if (by === "api_key") return "API key";
  if (by === "account") return "account";
  return "model";
}

export function buildMessage(result: LeaderboardResult, opts: MessageOptions): SlackMessage {
  const period = formatPeriod(result.fromMs, result.toMs, opts.timeZone);
  const dimension = dimensionLabel(result.by);
  const totalImpact = tokenImpact(result.totals.totalTokens, opts.impact);

  const blocks: unknown[] = [
    {
      type: "header",
      text: { type: "plain_text", text: "🏆 Token Leaderboard" },
    },
    {
      type: "section",
      text: {
        type: "mrkdwn",
        text:
          `Top ${result.entries.length} by *tokens* across *${dimension}* usage over the last *${opts.intervalLabel}*\n${period}`,
      },
    },
    { type: "divider" },
  ];

  if (result.entries.length === 0) {
    blocks.push({
      type: "section",
      text: { type: "mrkdwn", text: "_No usage recorded in this period._" },
    });
  } else {
    blocks.push({
      type: "section",
      text: {
        type: "mrkdwn",
        text: result.entries.map((e) => renderEntry(e, opts.impact)).join("\n\n"),
      },
    });
  }

  blocks.push({
    type: "context",
    elements: [
      {
        type: "mrkdwn",
        text: `Total: ${formatTokens(result.totals.totalTokens)} tokens · ⚡ ≈${
          formatEnergy(totalImpact.kwh)
        } · 💧 ≈${formatWater(totalImpact.liters)} · source: ${opts.instanceUrl} · generated ${
          formatTimestamp(result.generatedAtMs, opts.timeZone)
        }`,
      },
    ],
  });

  return { text: buildTextFallback(result, opts), blocks };
}

function renderEntry(
  entry: { rank: number; name: string; subtitle: string; totalTokens: number },
  impact: ImpactFactors,
): string {
  const subtitle = entry.subtitle ? `  \`${entry.subtitle}\`` : "";
  const impactOf = tokenImpact(entry.totalTokens, impact);
  return (
    `${rankBadge(entry.rank)} *${entry.name}*${subtitle}\n` +
    `*${formatTokens(entry.totalTokens)} tokens*  ·  ⚡ ≈${formatEnergy(impactOf.kwh)}  ·  💧 ≈${
      formatWater(impactOf.liters)
    }`
  );
}

function buildTextFallback(result: LeaderboardResult, opts: MessageOptions): string {
  const head = `🏆 Token Leaderboard (last ${opts.intervalLabel})`;
  if (result.entries.length === 0) return `${head}: no usage recorded.`;
  const ranking = result.entries
    .map((e) => {
      const kwh = tokenImpact(e.totalTokens, opts.impact).kwh;
      return `${e.rank}. ${e.name} — ${formatTokens(e.totalTokens)} tokens (≈${formatEnergy(kwh)})`;
    })
    .join("; ");
  return `${head}: ${ranking}`;
}

export async function postToSlack(target: SlackConfig, message: SlackMessage): Promise<void> {
  if (target.mode === "webhook") {
    await postWebhook(target.webhookUrl, message);
    return;
  }
  await postBotMessage(target.botToken, target.channel, message);
}

async function postWebhook(webhookUrl: string, message: SlackMessage): Promise<void> {
  const res = await fetch(webhookUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: message.text, blocks: message.blocks }),
  });
  const body = await res.text();
  if (!res.ok || body !== "ok") {
    throw new Error(`Slack webhook failed (HTTP ${res.status}): ${body}`);
  }
}

async function postBotMessage(
  token: string,
  channel: string,
  message: SlackMessage,
): Promise<void> {
  const res = await fetch("https://slack.com/api/chat.postMessage", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ channel, text: message.text, blocks: message.blocks }),
  });
  const payload = await res.json() as { ok?: boolean; error?: string };
  if (!res.ok || !payload.ok) {
    throw new Error(`Slack chat.postMessage failed: ${payload.error ?? `HTTP ${res.status}`}`);
  }
}
