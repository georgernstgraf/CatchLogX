import { describe, expect, it } from "vitest";
import { ESLint } from "eslint";

// Guards the lint gate itself (#174). eslint-config-next pulls in
// eslint-plugin-react, -import and -jsx-a11y, whose peer ranges stop at
// eslint 9; under eslint 10 they only load through the scoped `overrides` in
// package.json. If a later upgrade breaks one of them, `npm run lint` can stay
// green while whole rule families have silently stopped running. This test
// lints one snippet that breaks a rule from each plugin and expects every
// finding.
const PROBE = `
const items = [1, 2];
export function Probe() {
  return (
    <div>
      {items.map((i) => <span>{i}</span>)}
      <img src="/x.png" />
      <div aria-foo="x" />
    </div>
  );
}
export default { a: 1 };
`;

describe("eslint.config.mjs", () => {
  it("runs the rules of every plugin that eslint-config-next brings", async () => {
    const eslint = new ESLint({ cwd: process.cwd() });
    const [result] = await eslint.lintText(PROBE, {
      filePath: "components/probe.tsx",
    });

    expect(result.fatalErrorCount).toBe(0);
    const ruleIds = result.messages.map((m) => m.ruleId);
    expect(ruleIds).toEqual(
      expect.arrayContaining([
        "react/jsx-key",
        "jsx-a11y/alt-text",
        "jsx-a11y/aria-props",
        "import/no-anonymous-default-export",
        "@next/next/no-img-element",
      ]),
    );
  }, 60_000);
});
