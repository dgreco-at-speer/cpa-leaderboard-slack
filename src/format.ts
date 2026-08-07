// Display formatting helpers: compact token counts, energy and water volumes,
// and the human-readable period window used in Slack messages.

/** Compact integer formatting, e.g. `1.23M`, `45.2K`, `980`. */
export function formatCompact(value: number): string {
  const abs = Math.abs(value);
  if (abs >= 1_000_000_000) return `${trim(value / 1_000_000_000)}B`;
  if (abs >= 1_000_000) return `${trim(value / 1_000_000)}M`;
  if (abs >= 1_000) return `${trim(value / 1_000)}K`;
  return String(value);
}

/** Tokens are whole units; format compactly with thousands separators below 1K. */
export function formatTokens(tokens: number): string {
  if (Math.abs(tokens) >= 1000) return formatCompact(tokens);
  return tokens.toLocaleString("en-US");
}

/** Energy: kWh, switching to MWh at >=1000. */
export function formatEnergy(kwh: number): string {
  if (Math.abs(kwh) >= 1000) return `${trim(kwh / 1000)} MWh`;
  return `${Math.round(kwh)} kWh`;
}

/** Water volume: liters, switching to m³ at >=1000. */
export function formatWater(liters: number): string {
  if (Math.abs(liters) >= 1000) return `${trim(liters / 1000)} m³`;
  return `${Math.round(liters)} L`;
}

/** Single timestamp label, e.g. `Aug 7, 3:00 PM UTC`. */
export function formatTimestamp(ms: number, timeZone = "UTC"): string {
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZoneName: "short",
    timeZone,
  }).format(new Date(ms));
}

/** `Aug 7, 3:00 PM → 4:00 PM UTC` style period label. */
export function formatPeriod(fromMs: number, toMs: number, timeZone = "UTC"): string {
  return `${formatTimestamp(fromMs, timeZone)} → ${formatTimestamp(toMs, timeZone)}`;
}

function trim(n: number): string {
  // Two significant decimals, trailing zeros stripped.
  return n.toFixed(2).replace(/\.?0+$/, "");
}
