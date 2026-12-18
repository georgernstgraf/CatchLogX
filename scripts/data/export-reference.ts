// Derives the reference data from the database (#234). The database is the
// master (species are maintained in the admin GUI, #201); the outputs are
// derived copies with a provenance header.
//
//   QUERY_DATABASE_URL=… npx tsx scripts/data/export-reference.ts            # dry run: report the drift
//   QUERY_DATABASE_URL=… npx tsx scripts/data/export-reference.ts --write    # write assets/species.json
//   QUERY_DATABASE_URL=… npx tsx scripts/data/export-reference.ts --check    # exit 1 when the JSON drifted
//   … --write --reference-dir ../CatchLogX-Data/reference                  # plus the SQL snapshots
//   … --source "claw dev DB (production backup)"                           # provenance label (e.g. behind an SSH tunnel)
//
// Read-only by construction: it connects only as the read-only role
// clx_readonly (QUERY_DATABASE_URL, lib/queryPrisma.ts) and never falls back
// to DATABASE_URL. The SQL snapshots carry research data (site coordinates)
// and belong in the private data repo, never in this repo.

import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { SpeciesMasterRow } from "@/lib/fishSpecies";
import { getQueryPrisma } from "@/lib/queryPrisma";
import {
  buildInsertSql,
  buildSpeciesFile,
  describeDatabase,
  parseSpeciesFile,
  speciesDataEqual,
  type SpeciesFileSource,
} from "@/lib/referenceExport";

const SCRIPT = "scripts/data/export-reference.ts";
const JSON_PATH = path.join("assets", "species.json");

const SPECIES_COLUMNS = ["id", "speciesName", "germanName", "family"] as const;
const SITE_COLUMNS = [
  "id",
  "siteCode",
  "riverName",
  "siteName",
  "landmarkUp",
  "latitude",
  "longitude",
  "landmarkDown",
  "latDown",
  "longDown",
  "localityLength",
  "localityWidth",
] as const;

function parseArgs(argv: string[]) {
  let mode: "" | "--write" | "--check" = "";
  let referenceDir: string | undefined;
  let sourceLabel: string | undefined;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (arg === "--write" || arg === "--check") mode = arg;
    else if (arg === "--reference-dir" && argv[i + 1]) referenceDir = argv[++i];
    else if (arg === "--source" && argv[i + 1]) sourceLabel = argv[++i];
    else {
      console.error(`Usage: tsx ${SCRIPT} [--write|--check] [--reference-dir <dir>] [--source <label>]`);
      process.exit(2);
    }
  }
  if (referenceDir && mode !== "--write") {
    console.error("--reference-dir only makes sense with --write");
    process.exit(2);
  }
  return { mode, referenceDir, sourceLabel };
}

function readPrevious(): SpeciesMasterRow[] {
  if (!existsSync(JSON_PATH)) return [];
  const raw = JSON.parse(readFileSync(JSON_PATH, "utf8"));
  // The pre-#234 file was a bare array; accept it once so the first export
  // can still carry the notInArtliste flags over.
  return Array.isArray(raw) ? (raw as SpeciesMasterRow[]) : parseSpeciesFile(raw);
}

function report(previous: SpeciesMasterRow[], current: SpeciesMasterRow[]) {
  const before = new Map(previous.map((s) => [s.id, s]));
  const after = new Map(current.map((s) => [s.id, s]));
  const added = current.filter((s) => !before.has(s.id)).map((s) => s.id);
  const removed = previous.filter((s) => !after.has(s.id)).map((s) => s.id);
  const changed = current
    .filter((s) => before.has(s.id) && !speciesDataEqual([before.get(s.id)!], [s]))
    .map((s) => s.id);
  console.log(
    `species: ${current.length} in DB, ${previous.length} in ${JSON_PATH} — ` +
      `added [${added.join(", ")}], removed [${removed.join(", ")}], changed [${changed.join(", ")}]`,
  );
}

async function main() {
  const { mode, referenceDir, sourceLabel } = parseArgs(process.argv.slice(2));
  const db = getQueryPrisma();

  const source: SpeciesFileSource = {
    generatedAt: new Date().toISOString(),
    database: sourceLabel ?? describeDatabase(process.env.QUERY_DATABASE_URL!),
    script: SCRIPT,
  };

  const speciesRows = (await db.fishSpecies.findMany({
    select: { id: true, speciesName: true, germanName: true, family: true },
    orderBy: { id: "asc" },
  })) as SpeciesMasterRow[];

  const previous = readPrevious();
  const json = buildSpeciesFile(speciesRows, previous, source);
  const current = parseSpeciesFile(JSON.parse(json));
  report(previous, current);

  if (mode === "--check") {
    if (!speciesDataEqual(previous, current)) {
      console.error(`❌ ${JSON_PATH} is out of date — run with --write`);
      process.exit(1);
    }
    console.log(`✅ ${JSON_PATH} matches the database`);
    return;
  }

  if (mode !== "--write") return;

  writeFileSync(JSON_PATH, json);
  console.log(`✅ wrote ${JSON_PATH} (${current.length} species)`);

  if (referenceDir) {
    const siteRows = await db.riverSite.findMany({ orderBy: { id: "asc" } });
    mkdirSync(referenceDir, { recursive: true });
    const outputs: [string, string][] = [
      ["fish_species.sql", buildInsertSql("fish_species", SPECIES_COLUMNS, speciesRows, source)],
      ["river_sites.sql", buildInsertSql("river_sites", SITE_COLUMNS, siteRows, source)],
    ];
    for (const [name, sql] of outputs) {
      writeFileSync(path.join(referenceDir, name), sql);
    }
    console.log(
      `✅ wrote ${referenceDir}/fish_species.sql (${speciesRows.length}) and river_sites.sql (${siteRows.length})`,
    );
  }
}

main()
  .catch((e) => {
    console.error("❌ export failed:", e);
    process.exitCode = 1;
  })
  .finally(async () => {
    await getQueryPrisma().$disconnect();
  });
