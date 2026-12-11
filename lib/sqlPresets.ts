// Preset queries of the SQL query page and the sampling drilldown (#103).
// Pure helper (no I/O, no secrets): safe to import from the "use client"
// SqlQueryComponent.

export interface PresetQuery {
  id: string;
  label: string;
  description: string;
  query: string;
  hasParameter?: boolean;
  parameterLabel?: string;
  parameterPlaceholder?: string;
}

/** Placeholder a parameterised preset carries in its SQL text. */
export const PARAMETER_PLACEHOLDER = "{{PARAMETER}}";

/**
 * Result column whose rows open the sampling drilldown: clicking a row loads
 * the catches of that sampling event. Must match the alias the presets use.
 */
export const SAMPLING_DRILLDOWN_COLUMN = "Sampling ID";

export const presetQueries: PresetQuery[] = [
  {
    id: "custom",
    label: "Custom Query",
    description: "Write your own SQL query",
    query: "SELECT * FROM fish_species;",
  },
  {
    id: "species_rivers",
    label: "Species by River/Sampling Site",
    description:
      "Shows which fish species occur in which rivers/sampling sites",
    query: `SELECT DISTINCT
  fs."speciesName" AS "Fish Species",
  fs."germanName" AS "German Name",
  rs."riverName" AS "River",
  rs."siteName" AS "Sampling Site",
  rs."siteCode" AS "Site Code"
FROM fish_catches fc
JOIN fish_species fs ON fc."speciesId" = fs.id
JOIN samplings s ON fc."samplingId" = s.id
JOIN river_sites rs ON s."siteId" = rs.id
ORDER BY rs."riverName", fs."speciesName";`,
  },
  {
    id: "species_by_site",
    label: "Species at River/Sampling Site",
    description:
      "Lists all species that occur at a specific river or sampling site",
    query: `SELECT DISTINCT
  fs."speciesName" AS "Fish Species",
  fs."germanName" AS "German Name",
  fs."family" AS "Family",
  COUNT(fc.id) AS "Catch Count"
FROM fish_catches fc
JOIN fish_species fs ON fc."speciesId" = fs.id
JOIN samplings s ON fc."samplingId" = s.id
JOIN river_sites rs ON s."siteId" = rs.id
WHERE rs."riverName" ILIKE '%{{PARAMETER}}%' OR rs."siteName" ILIKE '%{{PARAMETER}}%'
GROUP BY fs.id, fs."speciesName", fs."germanName", fs."family"
ORDER BY "Catch Count" DESC;`,
    hasParameter: true,
    parameterLabel: "River or Site Name",
    parameterPlaceholder: "e.g. Danube, Mur, ...",
  },
  {
    id: "samplings_by_river",
    label: "Sampling Events by River",
    description:
      "Lists all sampling events for a river with coordinates, elevation, and date",
    query: `SELECT
  s.id AS "Sampling ID",
  rs."riverName" AS "River",
  rs."siteName" AS "Sampling Site",
  rs."siteCode" AS "Site Code",
  rs.latitude AS "latitude",
  rs.longitude AS "longitude",
  s."catchDate" AS "Date",
  s.year AS "Year",
  s.method AS "Method",
  s."dataProvider" AS "Data Source",
  s.project AS "Project"
FROM samplings s
JOIN river_sites rs ON s."siteId" = rs.id
WHERE rs."riverName" ILIKE '%{{PARAMETER}}%'
ORDER BY s."catchDate" DESC NULLS LAST, s.year DESC;`,
    hasParameter: true,
    parameterLabel: "River Name",
    parameterPlaceholder: "e.g. Danube, Mur, ...",
  },
  {
    id: "catches_by_sampling",
    label: "Catches for a Sampling Event",
    description:
      "Shows all caught species with count and length for a specific sampling event",
    query: `SELECT
  fs."speciesName" AS "Fish Species",
  fs."germanName" AS "German Name",
  COUNT(fc.id) AS "Count",
  ROUND(AVG(fc."lengthMm")::numeric, 1) AS "Avg Length (mm)",
  MIN(fc."lengthMm") AS "Min Length (mm)",
  MAX(fc."lengthMm") AS "Max Length (mm)",
  ROUND(AVG(fc."totalWeightGr")::numeric, 1) AS "Avg Weight (g)"
FROM fish_catches fc
JOIN fish_species fs ON fc."speciesId" = fs.id
WHERE fc."samplingId" = {{PARAMETER}}
GROUP BY fs.id, fs."speciesName", fs."germanName"
ORDER BY "Count" DESC;`,
    hasParameter: true,
    parameterLabel: "Sampling ID",
    parameterPlaceholder: "e.g. 1, 2, 3, ...",
  },
  {
    id: "all_samplings",
    label: "All Sampling Events (with Coordinates)",
    description: "Overview of all sampling events with location information",
    query: `SELECT
  s.id AS "Sampling ID",
  rs."riverName" AS "River",
  rs."siteName" AS "Sampling Site",
  rs.latitude AS "latitude",
  rs.longitude AS "longitude",
  s."catchDate" AS "Date",
  s.year AS "Year",
  COUNT(fc.id) AS "Catch Count"
FROM samplings s
JOIN river_sites rs ON s."siteId" = rs.id
LEFT JOIN fish_catches fc ON fc."samplingId" = s.id
GROUP BY s.id, rs."riverName", rs."siteName", rs.latitude, rs.longitude, s."catchDate", s.year
ORDER BY s.year DESC, s."catchDate" DESC NULLS LAST;`,
  },
  {
    id: "fish_by_pit",
    label: "Catches of a PIT number",
    description: "All catches of a fish with a specific PIT-Tag-Number",
    query: `SELECT
  fc.id AS "Catch ID",
  fc."pitDec" AS "PIT DEC",
  fc."pitHex" AS "PIT HEX",
  fc."recapture" AS "Recapture",
  fs."speciesName" AS "Species",
  fs."germanName" AS "German Name",
  s."catchDate" AS "Date",
  rs."riverName" AS "River",
  rs."siteName" AS "Location",
  fc."lengthMm" AS "Length (mm)",
  fc."totalWeightGr" AS "Mass (g)"
FROM fish_catches fc
JOIN fish_species fs ON fc."speciesId" = fs.id
JOIN samplings s ON fc."samplingId" = s.id
JOIN river_sites rs ON s."siteId" = rs.id
WHERE fc."pitDec" = '{{PARAMETER}}'
ORDER BY s."catchDate" DESC;`,
    hasParameter: true,
    parameterLabel: "PIT DEC Number",
    parameterPlaceholder: "z.B. 3D9F.123456789",
  },
];

/** Replaces every parameter placeholder in a preset's SQL text. */
export function fillParameter(query: string, parameter: string): string {
  return query.split(PARAMETER_PLACEHOLDER).join(parameter);
}

/**
 * SQL for the drilldown below the results: the catches of one sampling event.
 * Reuses the "Catches for a Sampling Event" preset so the two cannot drift.
 * The id comes from a result cell and is spliced into SQL, so anything but a
 * positive integer is refused.
 */
export function buildSamplingDetailQuery(samplingId: number): string {
  if (!Number.isSafeInteger(samplingId) || samplingId < 1) {
    throw new Error(`Invalid sampling id: ${samplingId}`);
  }
  const preset = presetQueries.find((p) => p.id === "catches_by_sampling");
  if (!preset) throw new Error("Preset catches_by_sampling is missing");
  return fillParameter(preset.query, String(samplingId));
}
