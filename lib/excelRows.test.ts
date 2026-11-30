import { describe, expect, it } from "vitest";
import * as XLSX from "xlsx";

/** Compares two dotted versions numerically ("0.20.3" vs "0.19.3"). */
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

// `readDataRows` runs `XLSX.read` on every user upload. SheetJS fixed
// CVE-2023-30533 (prototype pollution from a crafted file, CVSS 7.8) in 0.19.3,
// but only on its own CDN — the npm registry stops at the vulnerable 0.18.5.
// Since #174 the package is pinned to the CDN tarball, which makes it invisible
// to `npm audit` and Dependabot. This test is the automatic guard that the
// upload read path never slides back to a vulnerable parser.
describe("xlsx parser on the upload read path (#174)", () => {
  it("is patched against CVE-2023-30533 (>= 0.19.3)", () => {
    expect(
      compareVersions(XLSX.version, "0.19.3"),
      `xlsx ${XLSX.version} is vulnerable to CVE-2023-30533`,
    ).toBeGreaterThanOrEqual(0);
  });
});
