import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

// A dialog and what opens over it (a calendar, a menu) must share one copy of the Radix layer module: with two copies
// the dialog does not know about the layer above it and switches off every click in it.
it("installs one copy of the Radix dismissable layer", () => {
  const { packages } = JSON.parse(readFileSync("../package-lock.json", "utf8")) as { packages: Record<string, unknown> }
  expect(Object.keys(packages).filter((path) => path.endsWith("/@radix-ui/react-dismissable-layer"))).toHaveLength(1)
})
