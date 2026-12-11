import { describe, expect, it } from "vitest";
import { visibleNavLinks } from "@/lib/navigation";

// Tests for the sidebar navigation shared by the desktop sidebar and the
// mobile menu (#230).

const titles = (role?: string | null) =>
  visibleNavLinks(role).map((link) => link.title);

describe("visibleNavLinks", () => {
  it("shows every page but Admin to viewers and signed-out visitors", () => {
    const expected = ["SQL Query", "New Import", "My Imports", "About CatchLogX"];
    expect(titles("VIEWER")).toEqual(expected);
    expect(titles(null)).toEqual(expected);
    expect(titles(undefined)).toEqual(expected);
  });

  it("adds Admin as the last entry for admins", () => {
    expect(titles("ADMIN")).toEqual([
      "SQL Query",
      "New Import",
      "My Imports",
      "About CatchLogX",
      "Admin",
    ]);
  });

  it("links to distinct absolute paths", () => {
    const paths = visibleNavLinks("ADMIN").map((link) => link.path);
    expect(new Set(paths).size).toBe(paths.length);
    for (const path of paths) expect(path.startsWith("/")).toBe(true);
  });
});
