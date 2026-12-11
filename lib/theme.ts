// Theme resolution for ThemeProvider (#173). Pure helper: no I/O, safe on
// both sides.

export type Theme = "light" | "dark";

/**
 * The theme to show: an explicit stored choice wins, otherwise the system
 * preference (`prefers-color-scheme: dark`) decides.
 */
export function resolveTheme(
  stored: string | null,
  prefersDark: boolean,
): Theme {
  if (stored === "dark" || stored === "light") return stored;
  return prefersDark ? "dark" : "light";
}
