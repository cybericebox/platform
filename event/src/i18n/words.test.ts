import { describe, expect, it } from "vitest"

import en from "../../messages/en.json"
import errorsEn from "../../messages/errors.en.json"
import errorsUk from "../../messages/errors.uk.json"
import uk from "../../messages/uk.json"

// The content container is a «модуль» (module), inside it a «варіант» (variant), and
// the item is a «завдання» (task). The old words must not come back into the texts.
// Placeholder names such as {subtasks} are code, not words people read.
const OLD_UK = /підзавдан|прапорец|прапорц|вправ/i
const OLD_EN = /sub-?task|challenge|exercise(?!\.(?:json|ya?ml))(?<!cib-exercise)/i
// The name of the catalog site; the thing inside it is a «module».
const SITE_NAME_EN = /exercise catalog/gi

function offenders(messages: unknown, old: RegExp, path = ""): string[] {
  if (typeof messages === "string") {
    return old.test(messages.replace(/\{[^{}]*\}/g, "").replace(SITE_NAME_EN, "")) ? [`${path}: ${messages}`] : []
  }
  return Object.entries(messages as Record<string, unknown>).flatMap(([key, value]) =>
    offenders(value, old, path ? `${path}.${key}` : key),
  )
}

describe("the words of the content model", () => {
  it.each([
    ["uk.json", uk, OLD_UK],
    ["errors.uk.json", errorsUk, OLD_UK],
    ["en.json", en, OLD_EN],
    ["errors.en.json", errorsEn, OLD_EN],
  ])("keeps the old words out of %s", (_file, messages, old) => {
    expect(offenders(messages, old)).toEqual([])
  })
})
