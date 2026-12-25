import { describe, expect, it } from "vitest";
import { resolveTheme } from "@/lib/theme";

// Tests for the theme resolution used by ThemeProvider (#173).

describe("resolveTheme", () => {
  it("uses a stored choice regardless of the system preference", () => {
    expect(resolveTheme("dark", false)).toBe("dark");
    expect(resolveTheme("light", true)).toBe("light");
  });

  it("falls back to the system preference without a stored choice", () => {
    expect(resolveTheme(null, true)).toBe("dark");
    expect(resolveTheme(null, false)).toBe("light");
  });

  it("ignores stored values that are not a theme", () => {
    expect(resolveTheme("purple", true)).toBe("dark");
    expect(resolveTheme("", false)).toBe("light");
  });
});
