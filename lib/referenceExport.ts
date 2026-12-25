// Reference-data export (#234): assets/species.json and the SQL snapshots in
// the data repo are derived from the database, which is the master since the
// admin GUI maintains species (#201). Pure functions only — the script
// (scripts/data/export-reference.ts) does the DB and file I/O.

import type { SpeciesMasterRow } from "./fishSpecies";

/** Provenance of a derived file: when, from which database, by which script. */
export type SpeciesFileSource = {
  generatedAt: string;
  database: string;
  script: string;
};

/** The on-disk shape of assets/species.json. */
export type SpeciesFile = {
  _source: SpeciesFileSource;
  species: SpeciesMasterRow[];
};

/**
 * Reads assets/species.json (already JSON-parsed). The one reader for every
 * consumer, so the envelope is checked in a single place.
 */
export function parseSpeciesFile(raw: unknown): SpeciesMasterRow[] {
  if (Array.isArray(raw)) {
    throw new Error(
      "species file is a bare array without _source — re-export it with scripts/data/export-reference.ts",
    );
  }
  if (typeof raw !== "object" || raw === null || !("_source" in raw)) {
    throw new Error("species file has no _source provenance header");
  }
  const species = (raw as { species?: unknown }).species;
  if (!Array.isArray(species)) {
    throw new Error("species file has no species array");
  }

  return species.map((entry, index) => {
    const e = entry as Record<string, unknown>;
    if (typeof e?.id !== "number" || typeof e.speciesName !== "string") {
      throw new Error(`species file: entry ${index} needs a numeric id and a speciesName`);
    }
    return toRow(e as SpeciesMasterRow);
  });
}

/** Fixed field order, notInArtliste only when set — keeps diffs of the file small. */
function toRow(entry: SpeciesMasterRow): SpeciesMasterRow {
  const row: SpeciesMasterRow = {
    id: entry.id,
    speciesName: entry.speciesName,
    germanName: entry.germanName ?? null,
    family: entry.family ?? null,
  };
  if (entry.notInArtliste) row.notInArtliste = true;
  return row;
}

const byId = (a: SpeciesMasterRow, b: SpeciesMasterRow) => a.id - b.id;

/**
 * Serializes the database rows as assets/species.json. The database has no
 * notInArtliste column, so the flag is carried over by id from the previous
 * file until the template is generated from the database (#185).
 */
export function buildSpeciesFile(
  rows: readonly SpeciesMasterRow[],
  previous: readonly SpeciesMasterRow[],
  source: SpeciesFileSource,
): string {
  const flagged = new Set(previous.filter((s) => s.notInArtliste).map((s) => s.id));
  const species = [...rows]
    .sort(byId)
    .map((s) => toRow({ ...s, notInArtliste: flagged.has(s.id) || undefined }));

  const file: SpeciesFile = { _source: source, species };
  return JSON.stringify(file, null, 2) + "\n";
}

/** Data equality for --check: order-independent, provenance is not compared. */
export function speciesDataEqual(
  a: readonly SpeciesMasterRow[],
  b: readonly SpeciesMasterRow[],
): boolean {
  const canon = (rows: readonly SpeciesMasterRow[]) =>
    JSON.stringify([...rows].sort(byId).map(toRow));
  return canon(a) === canon(b);
}

function sqlLiteral(value: unknown, column: string): string {
  if (value === null || value === undefined) return "NULL";
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new Error(`column ${column}: ${value} is not a SQL number`);
    return String(value);
  }
  if (typeof value === "string") return `'${value.replace(/'/g, "''")}'`;
  throw new Error(`column ${column}: cannot write a ${typeof value} as a SQL literal`);
}

const quoteIdent = (name: string) => `"${name.replace(/"/g, '""')}"`;

/**
 * A plain-INSERT snapshot of a reference table, loadable with `psql -f` into
 * an empty table. Rows are sorted by id; the id sequence is moved past the
 * highest id at the end.
 */
export function buildInsertSql(
  table: string,
  columns: readonly string[],
  rows: readonly Record<string, unknown>[],
  source: SpeciesFileSource,
): string {
  const t = quoteIdent(table);
  const cols = columns.map(quoteIdent).join(", ");
  const sorted = [...rows].sort((a, b) => Number(a.id) - Number(b.id));

  const lines = [
    `-- ${table}: derived snapshot, not the master (the master is the database, maintained in the admin GUI).`,
    `-- generated ${source.generatedAt} from ${source.database} by ${source.script}`,
    `-- ${sorted.length} rows`,
    "",
    ...sorted.map(
      (r) => `INSERT INTO ${t} (${cols}) VALUES (${columns.map((c) => sqlLiteral(r[c], c)).join(", ")});`,
    ),
    "",
    `SELECT setval(pg_get_serial_sequence('${t}', 'id'), (SELECT max("id") FROM ${t}));`,
  ];
  return lines.join("\n") + "\n";
}

/** host[:port]/dbname of a connection URL — never the user or the password. */
export function describeDatabase(url: string): string {
  const parsed = new URL(url);
  return `${parsed.host}${parsed.pathname}`;
}
