import { readFileSync } from "node:fs";
import path from "node:path";
import { prisma } from "@/lib/prisma";
import { parseSpeciesFile } from "@/lib/referenceExport";
import { assertSeedAllowed } from "@/lib/seedGuard";
import { syncSeedSequence } from "@/lib/seedSequences";

// Species master data for a fresh database: assets/species.json, derived from
// the database by scripts/data/export-reference.ts (#234). The seed only
// upserts it per id so existing ids stay stable.
const SPECIES = parseSpeciesFile(
  JSON.parse(readFileSync(path.join(process.cwd(), "assets", "species.json"), "utf8")),
);

async function main() {
  await assertSeedAllowed({ script: "insert-fish.ts" });

  for (const s of SPECIES) {
    await prisma.fishSpecies.upsert({
      where: { id: s.id },
      update: {
        speciesName: s.speciesName,
        germanName: s.germanName,
        family: s.family,
      },
      create: {
        id: s.id,
        speciesName: s.speciesName,
        germanName: s.germanName,
        family: s.family,
      },
    });
  }

  await syncSeedSequence("fish_species");

  console.log(`✅ Insert/Update completed for ${SPECIES.length} species.`);
}

main()
  .catch((e) => {
    console.error("❌ Seed failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
