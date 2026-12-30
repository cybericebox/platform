import { describe, expect, it } from "vitest"
import { errorsEn, errorsUk } from "@/i18n/errorTexts"
import { ARCHIVE_CONTENT_ERROR_CODES } from "@/lib/exerciseErrors"

describe("ARCHIVE_CONTENT_ERROR_CODES", () => {
  it.each([...ARCHIVE_CONTENT_ERROR_CODES])("%i has a uk and an en text", (code) => {
    expect(errorsUk[String(code)]).toBeTruthy()
    expect(errorsEn[String(code)]).toBeTruthy()
  })
})
