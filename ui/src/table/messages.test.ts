import { expect, it } from "vitest"
import commonEn from "../../messages/common.en.json"
import commonUk from "../../messages/common.uk.json"
import en from "../../messages/en.json"
import uk from "../../messages/uk.json"

it("has the shared texts in both languages", () => {
  expect(Object.keys(en).sort()).toEqual(Object.keys(uk).sort())
})

it("has the texts of every site in both languages, apart from the others", () => {
  expect(Object.keys(commonEn).sort()).toEqual(Object.keys(commonUk).sort())
  expect(Object.keys(commonEn).filter((key) => key in en)).toEqual([])
})

it("uses one apostrophe in the Ukrainian texts", () => {
  expect(JSON.stringify([uk, commonUk]).match(/[а-яіїєґ]['’][а-яіїєґ]/gi)).toBeNull()
})
