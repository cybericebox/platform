import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import uk from "../../../messages/uk.json"
import en from "../../../messages/en.json"
import { AuthSidePanel, type AuthVariant } from "./AuthSidePanel"

const VARIANTS: AuthVariant[] = ["signin", "signup", "recover", "reset", "setup"]
const lines = (variant: AuthVariant) =>
  [...renderToStaticMarkup(<AuthSidePanel variant={variant} />).matchAll(/<li[^>]*>.*?<span[^>]*>([^<]+)<\/span><\/li>/g)].map((m) => m[1])

describe("the lines of the side panel", () => {
  it("are three on every page and never repeat between pages", () => {
    const all = VARIANTS.flatMap((v) => {
      expect(lines(v)).toHaveLength(3)
      return lines(v)
    })
    expect(new Set(all).size).toBe(15)
  })

  it("have a text in both languages", () => {
    const keys = (m: Record<string, string>) => Object.keys(m).filter((k) => k.startsWith("authPanel.item."))
    expect(keys(uk)).toHaveLength(15)
    expect(keys(en)).toEqual(keys(uk))
  })
})
