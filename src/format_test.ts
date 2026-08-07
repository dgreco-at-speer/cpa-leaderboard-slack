import { assertEquals } from "@std/assert";
import {
  formatCompact,
  formatEnergy,
  formatPeriod,
  formatTimestamp,
  formatTokens,
  formatWater,
} from "./format.ts";

Deno.test("formatCompact scales with K/M/B", () => {
  assertEquals(formatCompact(0), "0");
  assertEquals(formatCompact(999), "999");
  assertEquals(formatCompact(1_500), "1.5K");
  assertEquals(formatCompact(1_500_000), "1.5M");
  assertEquals(formatCompact(2_300_000_000), "2.3B");
});

Deno.test("formatTokens keeps sub-thousand values grouped", () => {
  assertEquals(formatTokens(500), "500");
  assertEquals(formatTokens(1_500), "1.5K");
  assertEquals(formatTokens(12_345_000), "12.35M");
});

Deno.test("formatEnergy switches kWh to MWh at 1000", () => {
  assertEquals(formatEnergy(0), "0 kWh");
  assertEquals(formatEnergy(420), "420 kWh");
  assertEquals(formatEnergy(3_420), "3.42 MWh");
});

Deno.test("formatWater switches liters to m³ at 1000", () => {
  assertEquals(formatWater(0), "0 L");
  assertEquals(formatWater(420), "420 L");
  assertEquals(formatWater(6_840), "6.84 m³");
});

Deno.test("formatPeriod spans two timestamps with an arrow", () => {
  const label = formatPeriod(1_700_000_000_000, 1_700_003_600_000, "UTC");
  assertEquals(label.includes("→"), true);
  assertEquals(label.includes("UTC"), true);
});

Deno.test("formatTimestamp renders a single instant", () => {
  assertEquals(formatTimestamp(1_700_000_000_000, "UTC").includes("UTC"), true);
});
