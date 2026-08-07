// Thin client for the CPA-Manager-Plus Manager Server API plus a pure
// `buildLeaderboard` that turns an analytics response into ranked entries.
//
// Endpoint: POST /v0/management/monitoring/analytics
// Body:     { from_ms, to_ms, include: { summary, model_stats | api_key_stats | account_stats } }
// Auth:     Authorization: Bearer <management key>

import type { LeaderboardBy } from "./config.ts";

export interface LeaderboardEntry {
  rank: number;
  /** Primary label (model name, API-key alias, account label). */
  name: string;
  /** Secondary identifier shown beneath the name. */
  subtitle: string;
  totalTokens: number;
}

export interface LeaderboardResult {
  by: LeaderboardBy;
  fromMs: number;
  toMs: number;
  generatedAtMs: number;
  entries: LeaderboardEntry[];
  totals: { totalTokens: number };
}

export interface BuildOptions {
  by: LeaderboardBy;
  size: number;
  fromMs: number;
  toMs: number;
  generatedAtMs: number;
  /** apiKeyHash -> alias, only used for `by: "api_key"`. */
  aliases: Map<string, string>;
}

export class CpaApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
    public readonly body: string,
  ) {
    super(`${message} (HTTP ${status})`);
    this.name = "CpaApiError";
  }
}

// Minimal view of the analytics response — only the fields we read.
interface StatRow {
  model?: string;
  id?: string;
  api_key_hash?: string;
  account_snapshot?: string;
  auth_label_snapshot?: string;
  total_tokens: number;
}

export interface AnalyticsResponse {
  generated_at_ms?: number;
  summary?: { total_tokens?: number };
  model_stats?: StatRow[];
  api_key_stats?: StatRow[];
  account_stats?: StatRow[];
}

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string },
) => Promise<Response> | Response;

const INCLUDE_FLAGS: Record<LeaderboardBy, string> = {
  model: "model_stats",
  api_key: "api_key_stats",
  account: "account_stats",
};

export class CpaClient {
  constructor(
    private readonly baseUrl: string,
    private readonly key: string,
    private readonly fetchImpl: FetchLike = fetch,
  ) {}

  async leaderboard(
    fromMs: number,
    toMs: number,
    opts: { by: LeaderboardBy; size: number },
  ): Promise<LeaderboardResult> {
    const flag = INCLUDE_FLAGS[opts.by];
    const body = {
      from_ms: fromMs,
      to_ms: toMs,
      include: { summary: true, [flag]: true },
    };
    const res = await this.postJson<AnalyticsResponse>(
      "/v0/management/monitoring/analytics",
      body,
    );

    const aliases = opts.by === "api_key" ? await this.apiKeyAliases() : new Map<string, string>();

    return buildLeaderboard(res, {
      by: opts.by,
      size: opts.size,
      fromMs,
      toMs,
      generatedAtMs: res.generated_at_ms ?? Date.now(),
      aliases,
    });
  }

  private async apiKeyAliases(): Promise<Map<string, string>> {
    try {
      const res = await this.getJson<{ items?: Array<{ apiKeyHash: string; alias: string }> }>(
        "/v0/management/api-key-aliases",
      );
      const map = new Map<string, string>();
      for (const item of res.items ?? []) {
        if (item.apiKeyHash && item.alias) map.set(item.apiKeyHash, item.alias);
      }
      return map;
    } catch (err) {
      if (err instanceof CpaApiError) throw err;
      // Alias lookup is best-effort; fall back to raw hashes on transport errors.
      return new Map();
    }
  }

  private postJson<T>(path: string, body: unknown): Promise<T> {
    return this.request<T>(path, "POST", JSON.stringify(body));
  }

  private getJson<T>(path: string): Promise<T> {
    return this.request<T>(path, "GET");
  }

  private async request<T>(path: string, method: string, body?: string): Promise<T> {
    const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${this.key}`,
        "Content-Type": "application/json",
      },
      body,
    });
    const text = await res.text();
    if (!res.ok) {
      throw new CpaApiError(`CPA API ${path} failed`, res.status, text);
    }
    return text ? JSON.parse(text) as T : {} as T;
  }
}

/** Rank analytics rows into a leaderboard. Pure and side-effect free for testing. */
export function buildLeaderboard(res: AnalyticsResponse, opts: BuildOptions): LeaderboardResult {
  const rows = pickRows(res, opts.by);

  const entries = rows
    .map((row) => {
      const { name, subtitle } = labelFor(row, opts);
      return { name, subtitle, totalTokens: row.total_tokens ?? 0 };
    })
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, opts.size)
    .map((entry, index) => ({ ...entry, rank: index + 1 }));

  return {
    by: opts.by,
    fromMs: opts.fromMs,
    toMs: opts.toMs,
    generatedAtMs: opts.generatedAtMs,
    entries,
    totals: { totalTokens: res.summary?.total_tokens ?? 0 },
  };
}

function pickRows(res: AnalyticsResponse, by: LeaderboardBy): StatRow[] {
  if (by === "model") return res.model_stats ?? [];
  if (by === "api_key") return res.api_key_stats ?? [];
  return res.account_stats ?? [];
}

function labelFor(row: StatRow, opts: BuildOptions): { name: string; subtitle: string } {
  if (opts.by === "model") {
    return { name: row.model || "Unknown model", subtitle: "" };
  }
  if (opts.by === "api_key") {
    const alias = row.api_key_hash ? opts.aliases.get(row.api_key_hash) : undefined;
    if (alias) return { name: alias, subtitle: "" };
    if (row.auth_label_snapshot) return { name: row.auth_label_snapshot, subtitle: "" };
    // No friendly name: fall back to a masked hash as the identifier.
    return { name: maskHash(row.api_key_hash ?? row.id ?? "") || "Unknown API key", subtitle: "" };
  }
  // account
  const name = row.auth_label_snapshot || row.account_snapshot || row.id || "Unknown account";
  const subtitle = row.account_snapshot && row.account_snapshot !== name
    ? row.account_snapshot
    : "";
  return { name, subtitle };
}

/** `a1b2…wxyz` style short identifier for hashes that have no friendly alias. */
function maskHash(hash: string): string {
  if (!hash) return "";
  if (hash.length <= 8) return hash;
  return `${hash.slice(0, 4)}…${hash.slice(-4)}`;
}
