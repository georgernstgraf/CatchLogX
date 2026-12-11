import { describe, expect, it } from "vitest";
import {
  PARAMETER_PLACEHOLDER,
  SAMPLING_DRILLDOWN_COLUMN,
  buildSamplingDetailQuery,
  fillParameter,
  presetQueries,
} from "@/lib/sqlPresets";

// Tests for the SQL page presets and the sampling drilldown (#103).

/** Output aliases (`AS "..."`) a preset's SELECT list produces. */
function aliasesOf(query: string): string[] {
  return [...query.matchAll(/\bAS\s+"([^"]+)"/gi)].map((m) => m[1]);
}

describe("sampling drilldown column", () => {
  it("is an output column of at least one preset (regression #103)", () => {
    // The drilldown was wired to "Fishing-ID" while every preset aliases the
    // sampling id as "Sampling ID" — so no result ever became clickable.
    const presetsWithColumn = presetQueries.filter((p) =>
      aliasesOf(p.query).includes(SAMPLING_DRILLDOWN_COLUMN),
    );
    expect(presetsWithColumn.map((p) => p.id)).toEqual(
      expect.arrayContaining(["samplings_by_river", "all_samplings"]),
    );
  });

  it("is the alias of the samplings primary key in those presets", () => {
    for (const p of presetQueries) {
      if (!aliasesOf(p.query).includes(SAMPLING_DRILLDOWN_COLUMN)) continue;
      expect(p.query).toContain(`s.id AS "${SAMPLING_DRILLDOWN_COLUMN}"`);
    }
  });

  it("matches the parameter label of the 'catches for a sampling' preset", () => {
    const preset = presetQueries.find((p) => p.id === "catches_by_sampling");
    expect(preset?.parameterLabel).toBe(SAMPLING_DRILLDOWN_COLUMN);
  });
});

describe("buildSamplingDetailQuery", () => {
  it("is the 'catches for a sampling' preset with the id filled in", () => {
    const preset = presetQueries.find((p) => p.id === "catches_by_sampling")!;
    expect(buildSamplingDetailQuery(42)).toBe(fillParameter(preset.query, "42"));
  });

  it("refuses ids that are not positive integers", () => {
    // The id comes from a result cell (Number(...)) and is spliced into SQL.
    expect(() => buildSamplingDetailQuery(Number.NaN)).toThrow();
    expect(() => buildSamplingDetailQuery(1.5)).toThrow();
    expect(() => buildSamplingDetailQuery(0)).toThrow();
  });
});

describe("fillParameter", () => {
  it("replaces every placeholder occurrence", () => {
    const q = `a = '${PARAMETER_PLACEHOLDER}' OR b = '${PARAMETER_PLACEHOLDER}'`;
    expect(fillParameter(q, "Mur")).toBe("a = 'Mur' OR b = 'Mur'");
  });

  it("leaves a query without placeholder unchanged", () => {
    expect(fillParameter("SELECT 1;", "x")).toBe("SELECT 1;");
  });
});
