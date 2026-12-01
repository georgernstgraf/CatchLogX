import * as XLSX from "xlsx";
import * as ExcelJS from "exceljs";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { buildZip, putArchive } from "@/lib/errorArchive";
import type { FileErrorGroup, FileReport } from "@/lib/uploadReport";
import {
  buildSiteCode,
  fileHash,
  parseDate,
  writeImports,
  type ImportRecord,
} from "@/services/importService";
import { validateImportFileName } from "@/lib/importFileName";
import {
  buildSpeciesIndex,
  normalizeSpeciesName,
  resolveSpecies,
  type SpeciesMasterEntry,
} from "@/lib/fishSpecies";
import {
  cellToText,
  isEmptyRow,
  toDataObjects,
  type CellValue,
  type SheetRow,
} from "@/lib/excelRows";

// Re-exported for the existing unit tests (#112); the implementation moved to
// lib/excelRows so the import path reads files with the same code (#202).
export { isEmptyRow };

// vereinheitlichen von Strings zum Vergleich
// Exported for unit tests (see services/uploadService.test.ts, #112).
export const normalize = (v: unknown): string =>
  String(v ?? "")
    .trim()
    .toLowerCase();

// Exported for unit tests (see services/uploadService.test.ts, #112).
export function readLists(workbook: XLSX.WorkBook) {
  const sheet = workbook.Sheets["List"];

  // No List sheet → return empty object; list validation will be skipped
  if (!sheet) return {};

  const rows: SheetRow[] = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
  }) as SheetRow[];

  const headers = rows[0] as string[];

  if (!headers || headers.length === 0) return {};

  const lists: Record<string, Set<string>> = {};

  for (let c = 0; c < headers.length; c++) {
    const name = normalize(headers[c]);

    const set = new Set<string>();

    for (let r = 1; r < rows.length; r++) {
      const value = rows[r][c];

      if (value) {
        set.add(normalize(value));
      }
    }
    lists[name] = set;
  }
  return lists;
}

//Prüfung der Listen

function inList(lists: Record<string, Set<string>>, listName: string) {
  const set = lists[normalize(listName)];

  // No List sheet or no matching column → accept any non-empty string
  if (!set) {
    return z.string().min(1);
  }

  return z
    .string()
    .min(1)
    .refine((v) => set.has(normalize(v)), {
      message: `Value not found in List sheet: ${listName}`,
    });
}

/**
 * The species column checked against the master in `fish_species` (#80).
 *
 * The uploaded file's own `List` sheet is **not** authoritative for species:
 * it validated the file against itself, which is how a name with a
 * non-breaking space passed the upload and then lost rows at the import.
 */
function inSpeciesMaster(index: Map<string, SpeciesMasterEntry>) {
  return z
    .string({ message: "Species must be a text value" })
    .min(1, { message: "Species is required" })
    .refine((v) => resolveSpecies(index, v) !== undefined, {
      message: "Species is not in the species master (fish_species)",
    });
}

// z.coerce.string() turns undefined/null into "undefined"/"null", and empty
// Excel cells arrive as undefined — map nullish to "" first so min(1) applies (#118).
const emptyIfNullish = <T extends z.ZodType>(schema: T) =>
  z.preprocess((v) => v ?? "", schema);

//Zod Schema
// Exported for unit tests (see services/uploadService.test.ts, #112).
export function buildSchema(
  lists: Record<string, Set<string>>,
  species?: Map<string, SpeciesMasterEntry>,
) {
  return z
    .object({
      country: inList(lists, "country"),
      river_name: emptyIfNullish(
        z.coerce
          .string({ message: "River name must be a text value" })
          .min(1, { message: "River name is required" }),
      ),
      year: z.coerce
        .number({ message: "Year must be a number" })
        .int({ message: "Year must be a whole number" })
        .min(1990, { message: "Year must be between 1990 and 2100" })
        .max(2100, { message: "Year must be between 1990 and 2100" }),
      data_provider: emptyIfNullish(
        z.coerce
          .string({ message: "Data provider must be a text value" })
          .min(1, { message: "Data provider is required" }),
      ),
      approval_required: z.enum(["yes", "no"], {
        message: "Approval must be 'yes' or 'no'",
      }),
      source: emptyIfNullish(
        z.coerce
          .string({ message: "Source must be a text value" })
          .min(1, { message: "Source is required" }),
      ),
      project: emptyIfNullish(
        z.coerce
          .string({ message: "Project name must be a text value" })
          .min(1, { message: "Project name is required" })
          .max(150, {
            message: "Project name must be less than 150 characters long",
          }),
      ),
      site_name: emptyIfNullish(
        z.coerce
          .string({ message: "Site name must be a text value" })
          .min(1, { message: "Site name is required" }),
      ),
      date: z.coerce.date({ message: "Invalid date format" }),
      fishing_district: z.coerce
        .string({ message: "Fishing district must be a text value" })
        .optional(),
      preclassification_stressor: z.coerce
        .string({ message: "Preclassification stressor must be a text value" })
        .optional(),
      landmark_up: z
        .union([
          z.coerce.string({ message: "Landmark up must be a text value" }),
          z.coerce.number(),
        ])
        .refine((v) => String(v).length <= 100, {
          message: "Landmark up must be at most 100 characters long",
        })
        .optional(),
      lat_up: z.coerce.number({ message: "Latitude up must be a number" }),
      long_up: z.coerce.number({ message: "Longitude up must be a number" }),
      landmark_down: z
        .union([
          z.coerce.string({ message: "Landmark down must be a text value" }),
          z.coerce.number(),
        ])
        .refine((v) => String(v).length <= 100, {
          message: "Landmark down must be at most 100 characters long",
        })
        .optional(),
      lat_down: z.coerce
        .number({ message: "Latitude down must be a number" })
        .optional(),
      long_down: z.coerce
        .number({ message: "Longitude down must be a number" })
        .optional(),
      length_site: z.coerce
        .number({ message: "Length site must be a number" })
        .optional(),
      width_site: z.coerce
        .number({ message: "Width site must be a number" })
        .optional(),
      temp: z.coerce
        .number({ message: "Temperature must be a number" })
        .optional(),
      conductivity: z.coerce
        .number({ message: "Conductivity must be a number" })
        .min(50, { message: "Conductivity must be at least 50" })
        .max(1500, { message: "Conductivity must be at most 1500" })
        .optional(),
      pH_value: z.coerce
        .number({ message: "pH value must be a number" })
        .min(0, { message: "pH value must be at least 0" })
        .max(14, { message: "pH value must be at most 14" })
        .optional(),
      ox_cont: z.coerce
        .number({ message: "Oxygen content must be a number" })
        .min(0, { message: "Oxygen content must be at least 0" })
        .max(20, { message: "Oxygen content must be at most 20" })
        .optional(),
      ox_sat: z.coerce
        .number({ message: "Oxygen saturation must be a number" })
        .min(20, { message: "Oxygen saturation must be at least 20" })
        .max(130, { message: "Oxygen saturation must be at most 130" })
        .optional(),
      mean_water_depth: z.coerce
        .number({ message: "Mean water depth must be a number" })
        .optional(),
      discharge: z.coerce
        .number({ message: "Discharge must be a number" })
        .optional(),
      method: inList(lists, "method"),
      sampling_time: inList(lists, "sampling time"),
      assessment: inList(lists, "assessment"),
      anodes: z.coerce
        .number({ message: "Anodes must be a number" })
        .int({ message: "Anodes must be a whole number" })
        .min(1, { message: "Anodes must be at least 1" })
        .max(10, { message: "Anodes must be at most 10" })
        .optional(),
      fished_length: z.coerce
        .number({ message: "Fished length must be a number" })
        .optional(),
      fished_width: z.coerce
        .number({ message: "Fished width must be a number" })
        .optional(),
      type_of_strip: z.coerce
        .string({ message: "Type of strip must be a text value" })
        .optional(),
      habitat: z.coerce
        .string({ message: "Habitat must be a text value" })
        .optional(),
      sample_id: z.coerce
        .string({ message: "Sample ID must be a text value" })
        .optional(),
      fish_id: z.coerce
        .number({ message: "Fish ID must be a number" })
        .int({ message: "Fish ID must be a whole number" })
        .optional(),
      species: species ? inSpeciesMaster(species) : inList(lists, "name of species"),
      total_length: z.coerce
        .number({ message: "Total length must be a number" })
        .optional(),
      weight: z.coerce
        .number({ message: "Weight must be a number" })
        .optional(),
      reader_id: z.coerce
        .string({ message: "Reader ID must be a text value" })
        .optional(),
      memory_id: z.coerce
        .number({ message: "Memory ID must be a number" })
        .int({ message: "Memory ID must be a whole number" })
        .optional(),
      pit_dec: z.coerce
        .string({ message: "Pit decimal must be a text value" })
        .optional(),
      pit_hex: z.coerce
        .string({ message: "Pit hex must be a text value" })
        .optional(),
      recapture: z.coerce
        .number({ message: "Recapture must be a number" })
        .int({ message: "Recapture must be a whole number" })
        .min(0, { message: "Recapture must be at least 0" })
        .max(1, { message: "Recapture must be at most 1" })
        .optional(),
      catch_efficiency: z.coerce
        .number({ message: "Catch efficiency must be a number" })
        .min(0, { message: "Catch efficiency must be at least 0" })
        .max(100, { message: "Catch efficiency must be at most 100" })
        .optional(),
      remark_raw_data: z.coerce
        .string({ message: "Remark raw data must be a text value" })
        .optional(),
      remark_import: z.coerce
        .string({ message: "Remark import must be a text value" })
        .optional(),
    })
    .superRefine((data, ctx) => {
      if (normalize(data.country) === "austria") {
        if (data.lat_up < 46 || data.lat_up > 49.1) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["lat_up"],
            message: "Latitude up must be between 46 and 49.1 when in Austria",
          });
        }

        if (data.long_up < 9.5 || data.long_up > 17.4) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            path: ["long_up"],
            message:
              "Longitude up must be between 9.5 and 17.4 when in Austria",
          });
        }
      }
    });
}

/** Columns every DATA sheet must provide. */
export const REQUIRED_COLUMNS = [
  "country",
  "river_name",
  "year",
  "data_provider",
  "approval_required",
  "source",
  "project",
  "site_name",
  "date",
  "lat_up",
  "long_up",
  "method",
  "sampling_time",
  "assessment",
  "species",
] as const;

/** One uploaded file as it arrives from the API. */
export type BulkUploadFile = {
  fileName: string;
  buffer: Buffer;
};

/** A single validation problem found in a file. */
export type ValidationError = {
  /** 1-based Excel row number (the header row is row 1). */
  row: number;
  /** Column the error belongs to, or `""` for file-level problems. */
  column: string;
  /** The offending cell value (`""` when the cell was empty). */
  value: string;
  /** Human-readable message that names the column and the value. */
  message: string;
};

/** Result of validating one file: structure plus row-level problems. */
/**
 * First occurrence of a PIT DEC in a file, plus every row of that tag that is
 * not marked as a recapture (checked against the database, #102).
 */
export type PitEntry = {
  speciesName: string;
  rowNum: number;
  rowsWithoutRecapture: number[];
};

/** One sampling (site + date) of a file, with its rows (#219). */
export type SamplingRef = {
  siteCode: string;
  river: string;
  site: string;
  /** Catch date as `YYYY-MM-DD`. */
  day: string;
  rows: number;
};

export type ValidatedFile = {
  fileName: string;
  buffer: Buffer;
  headers: string[];
  /** Header row plus data rows, cut at the first fully empty row. */
  rows: SheetRow[];
  /** Data rows in the DATA sheet, header excluded (#132). */
  dataRowCount: number;
  errors: ValidationError[];
  /** Set when the file cannot be parsed at all (missing sheet/columns …). */
  structuralError?: { error: string; details: string };
  /** File-level problem found after parsing, e.g. a duplicate import (#202). */
  fileError?: string;
  /** The file collides with an existing import (bytes or sampling) → 409 (#219). */
  conflict?: boolean;
  /** Samplings of the file, keyed `siteCode|YYYY-MM-DD` (#219). */
  samplings: Map<string, SamplingRef>;
  /** PIT DEC → species, used for the cross-file duplicate check. */
  pitDec: Map<string, PitEntry>;
};

export type BulkUploadOutcome =
  | {
      success: true;
      report: FileReport[];
      imports: ImportRecord[];
      samplings: number;
      catches: number;
    }
  | {
      success: false;
      /** 409 when a file collides with an import, 400 otherwise (#219). */
      status: 400 | 409;
      report: FileReport[];
      /** Annotated files; absent when the upload was refused before parsing. */
      zipToken?: string;
    };

const withValue = (message: string, value: string): string =>
  value ? `${message} (value: "${value}")` : message;

/** Removes path separators so a client file name is safe to store. */
export function sanitizeFileName(fileName: string): string {
  return fileName.replace(/[\\/]/g, "_").trim() || "upload.xlsx";
}

/**
 * Validates one workbook without touching the database (#88). Pure apart from
 * `XLSX.read`, so a bulk upload can validate every file before writing.
 *
 * `species` is the master from `fish_species` (#80). When it is passed, the
 * species column is checked against it and the file's own `List` sheet is
 * ignored for that column; without it (tests that do not exercise species) the
 * file's list applies.
 */
export function validateWorkbook(
  fileName: string,
  buffer: Buffer,
  species?: Map<string, SpeciesMasterEntry>,
): ValidatedFile {
  const base: ValidatedFile = {
    fileName,
    buffer,
    headers: [],
    rows: [],
    dataRowCount: 0,
    errors: [],
    pitDec: new Map(),
    samplings: new Map(),
  };

  let workbook: XLSX.WorkBook;
  try {
    // `dense` stores rows as arrays instead of per-cell objects: ~2x faster and
    // ~35% less peak memory on the BOKU bulk (247k rows, #132). Everything here
    // reads sheets through XLSX.utils.sheet_to_json, which supports dense mode.
    workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: true,
      dense: true,
    });
  } catch (error) {
    return {
      ...base,
      structuralError: {
        error: "Unreadable file",
        details: `The file could not be read as an Excel workbook: ${
          error instanceof Error ? error.message : String(error)
        }`,
      },
    };
  }

  const rowSchema = buildSchema(readLists(workbook), species);

  const sheet = workbook.Sheets["DATA"];
  if (!sheet) {
    return {
      ...base,
      structuralError: {
        error: "DATA sheet missing",
        details: "Required 'DATA' sheet is missing in the Excel file",
      },
    };
  }

  const rows = XLSX.utils.sheet_to_json(sheet, {
    header: 1,
    raw: true,
  }) as SheetRow[];

  if (!rows || rows.length === 0) {
    return {
      ...base,
      structuralError: {
        error: "No data found",
        details: "The DATA sheet contains no data",
      },
    };
  }

  const headers = (rows[0] as string[]) ?? [];
  if (!headers || headers.length === 0) {
    return {
      ...base,
      structuralError: {
        error: "No headers found",
        details: "The DATA sheet contains no column headers",
      },
    };
  }

  const missingColumns = REQUIRED_COLUMNS.filter((col) => !headers.includes(col));
  if (missingColumns.length > 0) {
    return {
      ...base,
      structuralError: {
        error: "Missing required columns",
        details: `Missing required columns: ${missingColumns.join(", ")}`,
      },
    };
  }

  // The `List` sheet is not required: it carries the Excel dropdowns, not the
  // import contract. Without it `inList` accepts free text for country/method/…
  // The species is checked against the master either way, so the reason for the
  // old structural error (#80) is gone (#213).
  const errors: ValidationError[] = [];
  // `pitDec` is the per-file index used by the cross-file and database checks
  // (first occurrence wins). `pitByDate` adds the catch date: one file is a
  // delivery for a river over many dates, so the same tag may legitimately
  // reappear on a later date (recapture). Twice on the same date is a copy
  // error (#80, #184).
  const pitDec = new Map<string, PitEntry>();
  const samplings = new Map<string, SamplingRef>();
  const pitByDate = new Map<string, { speciesName: string; rowNum: number }>();
  // A PIT can appear three times; the earlier row must not collect one error
  // per later occurrence.
  const flaggedPitRows = new Set<string>();
  let end = rows.length;

  const flagPit = (
    rowNum: number,
    pitDecValue: string,
    message: string,
  ): void => {
    const key = `${rowNum}\u0000${pitDecValue}`;
    if (flaggedPitRows.has(key)) return;
    flaggedPitRows.add(key);
    errors.push({ row: rowNum, column: "pit_dec", value: pitDecValue, message });
  };

  const dateKey = (value: CellValue): string =>
    value instanceof Date ? value.toISOString().slice(0, 10) : cellToText(value);

  // Same row logic as the import path (#202): header-keyed objects, cut at the
  // first empty row.
  const dataObjects = toDataObjects(headers, rows);
  end = dataObjects.length + 1;

  dataObjects.forEach((obj, index) => {
    const rowNum = index + 2;

    // Same site code and date the import uses to create the sampling (#219).
    const catchDate = parseDate(obj["date"]);
    if (catchDate && !Number.isNaN(catchDate.getTime())) {
      const siteCode = buildSiteCode(obj);
      const day = catchDate.toISOString().slice(0, 10);
      const key = `${siteCode}|${day}`;
      const ref = samplings.get(key);
      if (ref) {
        ref.rows += 1;
      } else {
        samplings.set(key, {
          siteCode,
          river: String(obj["river_name"] ?? "").trim(),
          site: String(obj["site_name"] ?? "").trim(),
          day,
          rows: 1,
        });
      }
    }

    const result = rowSchema.safeParse(obj);

    if (!result.success) {
      for (const issue of result.error.issues) {
        const column = String(issue.path[0] ?? "");
        const columnIndex = headers.indexOf(column);
        if (columnIndex === -1) continue;
        const value = cellToText(obj[column] as CellValue);
        errors.push({
          row: rowNum,
          column,
          value,
          message: withValue(issue.message, value),
        });
      }
    }

    const pitDecValue = obj["pit_dec"] ? String(obj["pit_dec"]).trim() : "";
    const speciesName = obj["species"] ? String(obj["species"]).trim() : "";

    if (pitDecValue && speciesName) {
      const date = dateKey(obj["date"]);
      const existing = pitByDate.get(`${pitDecValue}\u0000${date}`);

      if (existing) {
        // Same tag on the same date is a copy error, with the same species or
        // not; on a different date it is a legitimate recapture (#184).
        const sameSpecies =
          normalizeSpeciesName(existing.speciesName) ===
          normalizeSpeciesName(speciesName);
        const tail = sameSpecies
          ? "a PIT tag is unique per sampling."
          : `a PIT tag always belongs to the same individual — the rows name different species (row ${existing.rowNum}: ${existing.speciesName}, row ${rowNum}: ${speciesName}).`;

        // Both rows are marked, each pointing at the other occurrence.
        flagPit(
          existing.rowNum,
          pitDecValue,
          `PIT DEC ${pitDecValue} already appears in row ${rowNum} of this file with the same catch date (${date}); ${tail}`,
        );
        flagPit(
          rowNum,
          pitDecValue,
          `PIT DEC ${pitDecValue} already appears in row ${existing.rowNum} of this file with the same catch date (${date}); ${tail}`,
        );
      } else {
        pitByDate.set(`${pitDecValue}\u0000${date}`, {
          speciesName,
          rowNum,
        });
      }

      // Cross-file and database checks work per tag, not per date.
      const entry = pitDec.get(pitDecValue) ?? {
        speciesName,
        rowNum,
        rowsWithoutRecapture: [],
      };
      if (Number(obj["recapture"]) !== 1) {
        entry.rowsWithoutRecapture.push(rowNum);
      }
      pitDec.set(pitDecValue, entry);
    }
  });

  return {
    ...base,
    headers,
    rows: rows.slice(0, end),
    dataRowCount: Math.max(end - 1, 0),
    errors,
    pitDec,
    samplings,
  };
}

/**
 * Flags a PIT DEC that appears with different species *across* the files of
 * one bulk (#88). Both affected files get an error.
 */
export function crossFilePitCheck(files: ValidatedFile[]): void {
  const seen = new Map<
    string,
    { file: ValidatedFile; speciesName: string; rowNum: number }
  >();

  for (const file of files) {
    if (file.structuralError) continue;

    for (const [pitDec, info] of file.pitDec) {
      const prior = seen.get(pitDec);
      if (!prior) {
        seen.set(pitDec, {
          file,
          speciesName: info.speciesName,
          rowNum: info.rowNum,
        });
        continue;
      }

      if (prior.speciesName !== info.speciesName) {
        prior.file.errors.push({
          row: prior.rowNum,
          column: "pit_dec",
          value: pitDec,
          message: `PIT DEC ${pitDec} occurs with different species in file "${file.fileName}" (row ${info.rowNum}: ${info.speciesName}). It must always have the same species.`,
        });
        file.errors.push({
          row: info.rowNum,
          column: "pit_dec",
          value: pitDec,
          message: `PIT DEC ${pitDec} occurs with different species in file "${prior.file.fileName}" (row ${prior.rowNum}: ${prior.speciesName}). It must always have the same species.`,
        });
      }
    }
  }
}

/** PIT tags per lookup: a 13-file cutover has ~10⁴ distinct tags. */
const PIT_LOOKUP_BATCH = 500;

/**
 * Checks the PIT DEC species of every file against already stored catches.
 *
 * One batched lookup for the whole bulk instead of one query per tag (#80),
 * and no `recapture: false` filter — a PIT belongs to the same individual
 * whether or not an earlier catch was itself a recapture (#184).
 */
async function applyDbPitChecks(files: ValidatedFile[]): Promise<void> {
  const hits = new Map<
    string,
    {
      file: ValidatedFile;
      rowNum: number;
      speciesName: string;
      rowsWithoutRecapture: number[];
    }[]
  >();

  for (const file of files) {
    if (file.structuralError) continue;

    for (const [pitDec, info] of file.pitDec) {
      const list = hits.get(pitDec) ?? [];
      list.push({
        file,
        rowNum: info.rowNum,
        speciesName: info.speciesName,
        rowsWithoutRecapture: info.rowsWithoutRecapture,
      });
      hits.set(pitDec, list);
    }
  }

  const tags = [...hits.keys()];
  if (tags.length === 0) return;

  const stored = new Map<string, string>(); // pitDec -> species name in the DB
  for (let i = 0; i < tags.length; i += PIT_LOOKUP_BATCH) {
    const batch = tags.slice(i, i + PIT_LOOKUP_BATCH);
    try {
      const rows = await prisma.fishCatch.findMany({
        where: { pitDec: { in: batch } },
        select: { pitDec: true, species: { select: { speciesName: true } } },
        distinct: ["pitDec"],
      });

      for (const row of rows) {
        if (row.pitDec && !stored.has(row.pitDec)) {
          stored.set(row.pitDec, row.species.speciesName);
        }
      }
    } catch (dbError) {
      console.error("DB error while checking PIT DEC:", dbError);
      for (const pitDec of batch) {
        for (const hit of hits.get(pitDec) ?? []) {
          hit.file.errors.push({
            row: hit.rowNum,
            column: "pit_dec",
            value: pitDec,
            message: "Could not check PIT DEC against the database.",
          });
        }
      }
    }
  }

  for (const [pitDec, list] of hits) {
    const storedSpecies = stored.get(pitDec);
    if (storedSpecies === undefined) continue;

    for (const hit of list) {
      if (
        normalizeSpeciesName(storedSpecies) ===
        normalizeSpeciesName(hit.speciesName)
      ) {
        // Same individual again: every row of it must say recapture = 1 (#102).
        for (const row of hit.rowsWithoutRecapture) {
          hit.file.errors.push({
            row,
            column: "pit_dec",
            value: pitDec,
            message: `PIT DEC ${pitDec} already exists in the database; this catch must be marked as a recapture (recapture = 1).`,
          });
        }
        continue;
      }

      hit.file.errors.push({
        row: hit.rowNum,
        column: "pit_dec",
        value: pitDec,
        message: `PIT DEC ${pitDec} already exists in the database with a different species (${storedSpecies}); a PIT tag always belongs to the same individual.`,
      });
    }
  }
}

/** Groups identical errors (same column, value and message) into one entry. */
export function groupErrors(errors: ValidationError[]): FileErrorGroup[] {
  const groups = new Map<string, FileErrorGroup>();

  for (const error of errors) {
    const key = `${error.column}\u0000${error.value}\u0000${error.message}`;
    const existing = groups.get(key);
    if (existing) {
      existing.rows.push(error.row);
    } else {
      groups.set(key, {
        column: error.column,
        value: error.value,
        message: error.message,
        rows: [error.row],
      });
    }
  }

  return [...groups.values()].map((group) => ({
    ...group,
    rows: [...group.rows].sort((a, b) => a - b),
  }));
}

/** Turns a validated file into its report entry. */
export function buildFileReport(file: ValidatedFile): FileReport {
  if (file.structuralError) {
    return {
      fileName: file.fileName,
      status: "failed",
      totalRows: 0,
      passedRows: 0,
      failedRows: 0,
      errors: [
        {
          column: "-",
          value: "",
          message: file.structuralError.details,
          rows: [],
        },
      ],
    };
  }

  const failedRows = new Set(file.errors.map((error) => error.row));
  const totalRows = file.dataRowCount;

  // A file-level problem (e.g. a duplicate import) rejects the file without
  // blaming a row (#202).
  if (file.fileError) {
    return {
      fileName: file.fileName,
      status: "failed",
      totalRows,
      passedRows: 0,
      failedRows: totalRows,
      errors: [
        { column: "-", value: "", message: file.fileError, rows: [] },
        ...groupErrors(file.errors),
      ],
    };
  }

  return {
    fileName: file.fileName,
    status: file.errors.length > 0 ? "failed" : "passed",
    totalRows,
    passedRows: totalRows - failedRows.size,
    failedRows: failedRows.size,
    errors: groupErrors(file.errors),
  };
}

/**
 * Re-reads the DATA rows of a workbook for annotation (#132). Only the failure
 * path needs row data: rows are dropped after validation so that a large bulk
 * does not hold every workbook in memory.
 *
 * Exported for unit tests.
 */
export function readDataRowsForAnnotation(buffer: Buffer): SheetRow[] {
  try {
    const workbook = XLSX.read(buffer, {
      type: "buffer",
      cellDates: true,
      dense: true,
    });
    const sheet = workbook.Sheets["DATA"];
    if (!sheet) return [];
    return XLSX.utils.sheet_to_json(sheet, {
      header: 1,
      raw: true,
    }) as SheetRow[];
  } catch {
    // Unreadable workbooks are returned unchanged by buildAnnotatedWorkbook.
    return [];
  }
}

/** Restores the rows an annotated (failed) workbook needs. */
function withRowsForAnnotation(file: ValidatedFile): ValidatedFile {
  if (file.structuralError || file.errors.length === 0 || file.rows.length > 0) {
    return file;
  }
  return { ...file, rows: readDataRowsForAnnotation(file.buffer) };
}

/**
 * Rebuilds the workbook with the offending cells highlighted (red fill +
 * note), as the download users get on a failed upload. Files with only
 * structural problems are returned unchanged — there is nothing to mark.
 */
export async function buildAnnotatedWorkbook(
  file: ValidatedFile,
): Promise<Buffer> {
  if (file.structuralError || file.errors.length === 0) {
    return file.buffer;
  }

  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet("DATA");

  sheet.addRow(file.headers);
  for (let i = 1; i < file.rows.length; i++) {
    sheet.addRow(file.rows[i]);
  }

  for (const error of file.errors) {
    const columnIndex = file.headers.indexOf(error.column);
    if (columnIndex === -1) continue;

    const cell = sheet.getCell(error.row, columnIndex + 1);
    cell.fill = {
      type: "pattern",
      pattern: "solid",
      fgColor: { argb: "FFFF9999" }, // light red
    };
    cell.font = {
      color: { argb: "FFCC0000" }, // dark red
      bold: true,
    };
    cell.note = error.message;
  }

  return Buffer.from(await workbook.xlsx.writeBuffer());
}

/**
 * Rejects bytes that are already imported (#184).
 *
 * The check is global (across users) and also covers the same file twice in
 * one bulk. A deleted import leaves no row behind, so its bytes are free to be
 * imported again — there is no deletion filter to forget. The write path
 * re-checks inside its transaction.
 */
async function applyDuplicateHashChecks(
  files: BulkUploadFile[],
  validated: ValidatedFile[],
): Promise<void> {
  const hashes = files.map((file) => fileHash(file.buffer));

  const firstInBulk = new Map<string, number>();
  hashes.forEach((hash, index) => {
    const first = firstInBulk.get(hash);
    if (first === undefined) {
      firstInBulk.set(hash, index);
      return;
    }
    validated[index].fileError = `Identical file to "${validated[first].fileName}" in this upload.`;
    validated[index].conflict = true;
  });

  let stored: { id: string; fileName: string; fileHash: string; createdAt: Date }[];
  try {
    stored = await prisma.imports.findMany({
      where: { fileHash: { in: [...new Set(hashes)] } },
      select: { id: true, fileName: true, fileHash: true, createdAt: true },
    });
  } catch (dbError) {
    console.error("DB error while checking duplicate imports:", dbError);
    for (const file of validated) {
      if (!file.fileError) {
        file.fileError = "Could not check the file against earlier imports.";
      }
    }
    return;
  }

  if (stored.length === 0) return;

  const byHash = new Map(stored.map((row) => [row.fileHash, row]));
  hashes.forEach((hash, index) => {
    const existing = byHash.get(hash);
    if (!existing) return;
    validated[index].fileError =
      `This file was already imported on ${existing.createdAt.toISOString().slice(0, 10)} ` +
      `(import ${existing.id}, file "${existing.fileName}"). Delete that import first if you want to import it again.`;
    validated[index].conflict = true;
  });
}

/** Site codes and site ids per lookup. */
const SAMPLING_LOOKUP_BATCH = 500;
/** Samplings named in one conflict message; the rest are counted. */
const MAX_LISTED_SAMPLINGS = 10;

/**
 * One sampling (site + date) comes from exactly one file (#219). A file is
 * rejected when any of its samplings is already imported or appears in an
 * earlier file of the same upload. Identical rows inside one file are fine.
 * The unique index on (siteId, catchDate) covers the race with a parallel
 * upload; this check names the colliding import before anything is written.
 */
async function applySamplingConflictChecks(
  validated: ValidatedFile[],
): Promise<void> {
  const files = validated.filter((file) => !file.structuralError);
  const siteCodes = [
    ...new Set(
      files.flatMap((file) => [...file.samplings.values()].map((s) => s.siteCode)),
    ),
  ];

  // Existing samplings by `siteCode|YYYY-MM-DD`.
  const stored = new Map<string, { id: string; fileName: string; createdAt: Date }>();
  for (let i = 0; i < siteCodes.length; i += SAMPLING_LOOKUP_BATCH) {
    const sites = await prisma.riverSite.findMany({
      where: { siteCode: { in: siteCodes.slice(i, i + SAMPLING_LOOKUP_BATCH) } },
      select: { id: true, siteCode: true },
    });
    const codeById = new Map(sites.map((site) => [site.id, site.siteCode]));
    const ids = [...codeById.keys()];

    for (let j = 0; j < ids.length; j += SAMPLING_LOOKUP_BATCH) {
      const rows = await prisma.sampling.findMany({
        where: { siteId: { in: ids.slice(j, j + SAMPLING_LOOKUP_BATCH) } },
        select: {
          siteId: true,
          catchDate: true,
          import: { select: { id: true, fileName: true, createdAt: true } },
        },
      });
      for (const row of rows) {
        if (!row.catchDate) continue;
        const key = `${codeById.get(row.siteId)}|${row.catchDate.toISOString().slice(0, 10)}`;
        stored.set(key, row.import);
      }
    }
  }

  const earlierInUpload = new Map<string, string>(); // key -> file name
  for (const file of files) {
    const hits: string[] = [];
    let inDatabase = false;
    let inUpload = false;

    for (const [key, ref] of file.samplings) {
      const label = `${ref.river} / ${ref.site} / ${ref.day} (${ref.rows} row${ref.rows === 1 ? "" : "s"})`;
      const existing = stored.get(key);
      const earlier = earlierInUpload.get(key);
      if (existing) {
        inDatabase = true;
        hits.push(
          `${label} — import "${existing.fileName}" (${existing.id}, ${existing.createdAt.toISOString().slice(0, 10)})`,
        );
      } else if (earlier) {
        inUpload = true;
        hits.push(`${label} — file "${earlier}" in this upload`);
      }
    }

    for (const key of file.samplings.keys()) {
      if (!earlierInUpload.has(key)) earlierInUpload.set(key, file.fileName);
    }

    if (hits.length === 0) continue;

    const listed = hits.slice(0, MAX_LISTED_SAMPLINGS).join("; ");
    const more =
      hits.length > MAX_LISTED_SAMPLINGS
        ? ` … and ${hits.length - MAX_LISTED_SAMPLINGS} more`
        : "";
    const message =
      `${hits.length} sampling${hits.length === 1 ? " of this file already exists" : "s of this file already exist"}` +
      ` — a sampling (site + date) comes from exactly one file. ${conflictAdvice(inDatabase, inUpload)}: ${listed}${more}`;

    file.fileError = file.fileError ? `${file.fileError} ${message}` : message;
    file.conflict = true;
  }
}

/**
 * What helps against a sampling conflict (#219): deleting the earlier import
 * when the sampling is already stored, removing a file when two files of the
 * same upload carry it.
 */
function conflictAdvice(inDatabase: boolean, inUpload: boolean): string {
  const deleteImport = "Delete the earlier import first to replace it";
  const removeFile = "Remove one of the files from this upload";
  if (inDatabase && inUpload) return `${deleteImport}, and ${removeFile.toLowerCase()}`;
  return inDatabase ? deleteImport : removeFile;
}

/** Report entry for a file of an upload that was refused by its file names. */
function nameReport(fileName: string, message: string): FileReport {
  return {
    fileName,
    status: "failed",
    totalRows: 0,
    passedRows: 0,
    failedRows: 0,
    errors: [{ column: "-", value: "", message, rows: [] }],
  };
}

/**
 * Checks the file names before any file is read (#219): each name carries a
 * delivery date, is unique within the upload and was not imported before.
 * Returns `null` when all names are fine.
 */
async function checkImportFileNames(
  files: BulkUploadFile[],
): Promise<{ status: 400 | 409; report: FileReport[] } | null> {
  const names = files.map((file) => sanitizeFileName(file.fileName));
  const problems = new Map<number, string>();
  let conflict = false;

  names.forEach((name, index) => {
    const invalid = validateImportFileName(name);
    if (invalid) problems.set(index, invalid);
  });

  names.forEach((name, index) => {
    if (problems.has(index)) return;
    if (names.indexOf(name) !== index) {
      problems.set(index, `File name "${name}" appears more than once in this upload.`);
      conflict = true;
    }
  });

  const stored = await prisma.imports.findMany({
    where: { fileName: { in: [...new Set(names)] } },
    select: { id: true, fileName: true, createdAt: true },
  });
  const byName = new Map(stored.map((row) => [row.fileName, row]));
  names.forEach((name, index) => {
    const existing = byName.get(name);
    if (!existing || problems.has(index)) return;
    problems.set(
      index,
      `File name "${name}" was already imported on ${existing.createdAt.toISOString().slice(0, 10)} (import ${existing.id}). Delete that import first if you want to import a corrected file.`,
    );
    conflict = true;
  });

  if (problems.size === 0) return null;

  return {
    status: conflict ? 409 : 400,
    report: files.map((file, index) =>
      nameReport(
        file.fileName,
        problems.get(index) ??
          "Not checked: the upload was refused because of another file name.",
      ),
    ),
  };
}

/**
 * Validates and imports a bulk upload (1..N files, #88, #202).
 *
 * All-or-nothing: every file is validated first (read-only), then — only when
 * no file has an error — all files are imported in a single transaction. A
 * failure writes nothing and returns a report plus a token for the annotated
 * error ZIP.
 */
export async function processBulkUpload(
  files: BulkUploadFile[],
  userId: string,
): Promise<BulkUploadOutcome> {
  // File names first: a bad or already imported name refuses the upload
  // before any workbook is parsed (#219).
  const nameProblem = await checkImportFileNames(files);
  if (nameProblem) {
    return { success: false, ...nameProblem };
  }

  // The species master is the authority for the `species` column (#80); it is
  // loaded once for the whole bulk and passed to every file's validation.
  const speciesRows = await prisma.fishSpecies.findMany({
    select: { id: true, speciesName: true },
  });
  const speciesIndex = buildSpeciesIndex(speciesRows);

  // Row data is only needed to count rows and to annotate a FAILED workbook, so
  // it is released as soon as each file is validated (#132). Keeping every
  // workbook's rows alive made a 14-file / 247k-row bulk cost ~1.6 GB RSS on a
  // 3.8 GB host; the failure path re-reads the affected files instead.
  const validated: ValidatedFile[] = files.map((file) => {
    const result = validateWorkbook(file.fileName, file.buffer, speciesIndex);
    return { ...result, rows: [] };
  });

  crossFilePitCheck(validated);
  // Runs regardless of other errors so PIT conflicts are reported in the same round (#102).
  await applyDbPitChecks(validated);
  await applyDuplicateHashChecks(files, validated);
  await applySamplingConflictChecks(validated);

  const report = validated.map(buildFileReport);

  const failed = validated.filter(
    (file) =>
      file.structuralError || file.fileError || file.errors.length > 0,
  );

  if (failed.length > 0) {
    const entries = await Promise.all(
      failed.map(async (file) => ({
        fileName: file.fileName,
        data: await buildAnnotatedWorkbook(withRowsForAnnotation(file)),
      })),
    );
    return {
      success: false,
      status: failed.some((file) => file.conflict) ? 409 : 400,
      report,
      zipToken: putArchive(await buildZip(entries)),
    };
  }

  // One transaction for the whole bulk: imports, blobs, sites, samplings and
  // catches, or nothing at all (#202). Throws DuplicateImportError when a
  // concurrent upload won the race for the same bytes, ImportConflictError
  // when it won it for a file name or a sampling (#219).
  const outcome = await writeImports(
    files.map((file) => ({
      fileName: sanitizeFileName(file.fileName),
      buffer: file.buffer,
    })),
    userId,
    undefined,
    speciesIndex,
  );

  return {
    success: true,
    report,
    imports: outcome.imports,
    samplings: outcome.samplings,
    catches: outcome.catches,
  };
}
