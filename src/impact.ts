// Approximate operational footprint of LLM inference per token.
//
// These are order-of-magnitude averages; real figures vary enormously by model
// size, provider, data-center efficiency, and grid location. Both factors are
// configurable per-install (IMPACT_KWH_PER_M_TOKENS, IMPACT_L_WATER_PER_KWH)
// so you can tune them for your fleet.
//
// Electricity: ~2 kWh per 1M tokens (~0.002 Wh/token), within the
//   ~1.0–2.5 Wh/token range derived from Jegham et al. 2025, "How Hungry is
//   AI?" (arXiv:2505.09598), which reports 0.42–29 Wh per query across
//   400–11,500-token prompts for 30 frontier models in commercial datacenters.
// Water: ~2 L per kWh (on-site cooling + off-site electricity generation),
//   consistent with the EcoLogits WCF model (ecologits.ai) and the OECD AI
//   Policy Observatory's 1.8–12 L/kWh range for AI data centers.

export interface ImpactFactors {
  /** kWh of electricity per 1,000,000 tokens. */
  kwhPerMillionTokens: number;
  /** Liters of water consumed per kWh of electricity (on-site + off-site). */
  litersWaterPerKwh: number;
}

export const DEFAULT_IMPACT: ImpactFactors = {
  kwhPerMillionTokens: 2,
  litersWaterPerKwh: 2,
};

export interface Impact {
  kwh: number;
  liters: number;
}

export function tokenImpact(tokens: number, f: ImpactFactors): Impact {
  const kwh = (tokens / 1_000_000) * f.kwhPerMillionTokens;
  return { kwh, liters: kwh * f.litersWaterPerKwh };
}
