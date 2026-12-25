import { readFileSync } from "node:fs"
import { expect, it } from "vitest"

const css = readFileSync("src/styles/panel.css", "utf8")

it.each(["catalog-strips", "catalog-strip", "catalog-strip-warn", "catalog-strip-danger"])("styles .%s", (name) => {
  expect(css).toContain(`.${name} {`)
})
