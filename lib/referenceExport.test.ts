import { describe, expect, it } from "vitest";
import {
  buildInsertSql,
  buildSpeciesFile,
  describeDatabase,
  parseSpeciesFile,
  speciesDataEqual,
  type SpeciesFileSource,
} from "./referenceExport";
import type { SpeciesMasterRow } from "./fishSpecies";

// Reference-data export (#234): assets/species.json is derived from the
// database. Pure helpers only — the script does the DB and file I/O.

const source: SpeciesFileSource = {
  generatedAt: "2026-12-18T12:00:00.000Z",
  database: "127.0.0.1:5432/clx",
  script: "scripts/data/export-reference.ts",
};

const row = (
  id: number,
  speciesName: string,
  extra: Partial<SpeciesMasterRow> = {},
): SpeciesMasterRow => ({ id, speciesName, germanName: "", family: null, ...extra });

describe("parseSpeciesFile", () => {
  it("returns the species of a file with a provenance envelope", () => {
    const file = { _source: source, species: [row(1, "Abramis brama")] };

    expect(parseSpeciesFile(file)).toEqual([row(1, "Abramis brama")]);
  });

  it("rejects the old bare-array format with a hint to re-export", () => {
    expect(() => parseSpeciesFile([row(1, "Abramis brama")])).toThrow(/_source/);
  });

  it("rejects a file without a species array", () => {
    expect(() => parseSpeciesFile({ _source: source })).toThrow(/species/);
  });

  it("rejects an entry without a numeric id or a speciesName", () => {
    expect(() =>
      parseSpeciesFile({ _source: source, species: [{ id: "1", speciesName: "x" }] }),
    ).toThrow(/entry 0/);
    expect(() => parseSpeciesFile({ _source: source, species: [{ id: 1 }] })).toThrow(
      /entry 0/,
    );
  });
});

describe("buildSpeciesFile", () => {
  it("writes the envelope with _source first, sorted by id, newline-terminated", () => {
    const json = buildSpeciesFile([row(2, "B"), row(1, "A")], [], source);

    expect(json.endsWith("}\n")).toBe(true);
    const parsed = JSON.parse(json);
    expect(Object.keys(parsed)).toEqual(["_source", "species"]);
    expect(parsed._source).toEqual(source);
    expect(parsed.species.map((s: SpeciesMasterRow) => s.id)).toEqual([1, 2]);
  });

  it("keeps the field order id, speciesName, germanName, family", () => {
    const json = buildSpeciesFile(
      [{ family: "Leuciscidae", germanName: "Brachse", speciesName: "Abramis brama", id: 1 }],
      [],
      source,
    );

    expect(Object.keys(JSON.parse(json).species[0])).toEqual([
      "id",
      "speciesName",
      "germanName",
      "family",
    ]);
  });

  it("carries notInArtliste over by id from the previous file", () => {
    const previous = [row(1, "A"), row(2, "B", { notInArtliste: true })];

    const species = JSON.parse(
      buildSpeciesFile([row(1, "A"), row(2, "B renamed")], previous, source),
    ).species;

    expect(species[0]).not.toHaveProperty("notInArtliste");
    expect(species[1]).toEqual(row(2, "B renamed", { notInArtliste: true }));
  });

  it("drops the flag of an id that left the database", () => {
    const previous = [row(9, "Gone", { notInArtliste: true })];

    const species = JSON.parse(buildSpeciesFile([row(1, "A")], previous, source)).species;

    expect(species).toEqual([row(1, "A")]);
  });

  it("round-trips through parseSpeciesFile", () => {
    const rows = [row(1, "A", { germanName: "Ä", family: "F" })];

    expect(parseSpeciesFile(JSON.parse(buildSpeciesFile(rows, [], source)))).toEqual(rows);
  });
});

describe("speciesDataEqual", () => {
  it("ignores the provenance, so a fresh timestamp is no drift", () => {
    expect(speciesDataEqual([row(1, "A")], [row(1, "A")])).toBe(true);
  });

  it("detects a renamed, added or reflagged species", () => {
    expect(speciesDataEqual([row(1, "A")], [row(1, "B")])).toBe(false);
    expect(speciesDataEqual([row(1, "A")], [row(1, "A"), row(2, "B")])).toBe(false);
    expect(speciesDataEqual([row(1, "A")], [row(1, "A", { notInArtliste: true })])).toBe(false);
  });

  it("does not depend on the order of the entries", () => {
    expect(speciesDataEqual([row(1, "A"), row(2, "B")], [row(2, "B"), row(1, "A")])).toBe(true);
  });
});

describe("buildInsertSql", () => {
  const sql = buildInsertSql(
    "river_sites",
    ["id", "siteCode", "siteName", "latitude"],
    [
      { id: 2, siteCode: "b", siteName: null, latitude: 48.25 },
      { id: 1, siteCode: "a", siteName: "Hainburg's Brücke", latitude: -0.5 },
    ],
    source,
  );
  const lines = sql.trimEnd().split("\n");

  it("starts with a provenance comment that marks the file as derived", () => {
    expect(lines[0]).toMatch(/^-- /);
    expect(sql).toContain(source.generatedAt);
    expect(sql).toContain(source.database);
    expect(sql).toContain(source.script);
    expect(sql).toMatch(/not the master/i);
  });

  it("writes one INSERT per row, sorted by id, with quoted column names", () => {
    const inserts = lines.filter((l) => l.startsWith("INSERT"));

    expect(inserts).toEqual([
      `INSERT INTO "river_sites" ("id", "siteCode", "siteName", "latitude") VALUES (1, 'a', 'Hainburg''s Brücke', -0.5);`,
      `INSERT INTO "river_sites" ("id", "siteCode", "siteName", "latitude") VALUES (2, 'b', NULL, 48.25);`,
    ]);
  });

  it("ends by moving the id sequence past the highest id", () => {
    expect(lines.at(-1)).toBe(
      `SELECT setval(pg_get_serial_sequence('"river_sites"', 'id'), (SELECT max("id") FROM "river_sites"));`,
    );
  });

  it("is newline-terminated", () => {
    expect(sql.endsWith(";\n")).toBe(true);
  });

  it("refuses values it cannot write as a SQL literal", () => {
    expect(() =>
      buildInsertSql("t", ["id", "x"], [{ id: 1, x: Number.NaN }], source),
    ).toThrow(/x/);
    expect(() =>
      buildInsertSql("t", ["id", "x"], [{ id: 1, x: { a: 1 } }], source),
    ).toThrow(/x/);
  });
});

describe("describeDatabase", () => {
  it("keeps host, port and database name only", () => {
    expect(describeDatabase("postgresql://clx_readonly:s3cret@127.0.0.1:55432/clx?sslmode=disable")).toBe(
      "127.0.0.1:55432/clx",
    );
  });

  it("never leaks the password or the user", () => {
    const described = describeDatabase("postgresql://clx_readonly:s3cret@db.example/clx");

    expect(described).not.toContain("s3cret");
    expect(described).not.toContain("clx_readonly");
    expect(described).toBe("db.example/clx");
  });
});
