import { readFileSync } from "node:fs"
import { join } from "node:path"
import { expect, test } from "vitest"

// The sites build Tailwind over these files, so a class of a picture that is also a utility name gets the utility's
// style on top ("blur" blurred the rows of a hidden part).
const UTILITIES = ["blur", "grow", "shrink", "ring", "outline", "shadow", "border", "rounded", "visible", "invisible", "static", "fixed", "absolute", "relative", "block", "inline", "flex", "grid", "hidden", "table", "contents", "transform", "filter", "truncate", "resize", "underline", "uppercase", "italic", "isolate", "container"]

test.each(["StatePicture.tsx", "EventStatePicture.tsx"])("no class in %s is a Tailwind utility", (file) => {
  const source = readFileSync(join(import.meta.dirname, file), "utf8")
  const used = [...source.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})|(?:body|solid|className): "([^"]*)"/g), ...source.matchAll(/\b(?:R|P|L|C)\([^\n]*?"([a-z][a-z0-9 -]*)"\)/g)]
    .flatMap((found) => found.slice(1).join(" ").split(/\s+/))
  expect(used.filter((name) => UTILITIES.includes(name))).toEqual([])
})
