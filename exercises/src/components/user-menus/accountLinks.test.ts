import { describe, expect, it } from "vitest"
import { accountLinks, catalogAllowed, type AccountApp } from "./accountLinks"

const origins = {
  id: "https://id.cybericebox.local",
  admin: "https://admin.cybericebox.local",
  exercises: "https://exercises.cybericebox.local",
}
const everyone = { adminTier: true, catalog: true, returnTo: "https://x.cybericebox.local/a?b=1" }
const keys = (app: AccountApp, opts = everyone) => accountLinks(app, opts, origins).map((link) => link.key)

describe("account menu", () => {
  it("keeps one order and hides the current app", () => {
    expect(keys("event")).toEqual(["profile", "admin", "exercises"])
    expect(keys("main")).toEqual(["profile", "admin", "exercises"])
    expect(keys("id")).toEqual(["admin", "exercises"])
    expect(keys("admin")).toEqual(["profile", "exercises"])
    expect(keys("exercises")).toEqual(["profile", "admin"])
  })

  it("shows admin and catalog links only to allowed users", () => {
    expect(keys("event", { ...everyone, adminTier: false, catalog: false })).toEqual(["profile"])
    expect(keys("event", { ...everyone, adminTier: false })).toEqual(["profile", "exercises"])
  })

  it("sends the profile and catalog links back to the current page", () => {
    const [profile, , catalog] = accountLinks("event", everyone, origins)
    expect(profile.href).toBe(`https://id.cybericebox.local/profile?return_to=${encodeURIComponent(everyone.returnTo)}`)
    expect(catalog.href).toBe(`https://exercises.cybericebox.local?return_to=${encodeURIComponent(everyone.returnTo)}`)
    expect(accountLinks("event", { ...everyone, returnTo: "" }, origins)[0].href).toBe("https://id.cybericebox.local/profile")
  })

  it.each(["CanCreateCatalog", "CanPublish", "CanDelete", "CanExport", "CanImport"] as const)("offers the catalog for %s alone, as the catalog's own gate does", (right) => {
    expect(catalogAllowed({ IsAdmin: false, Events: [], [right]: true })).toBe(true)
  })

  it("opens the catalog to admins, event staff and module holders", () => {
    expect(catalogAllowed(null)).toBe(false)
    expect(catalogAllowed({ IsAdmin: false, Events: [] })).toBe(false)
    expect(catalogAllowed({ IsAdmin: true, Events: null })).toBe(true)
    expect(catalogAllowed({ IsAdmin: false, Events: [{ ID: "e" }] })).toBe(true)
    expect(catalogAllowed({ IsAdmin: false, Events: [], HasModuleGrants: true })).toBe(true)
    expect(catalogAllowed({ IsAdmin: false, Events: [], HasModuleGrants: false })).toBe(false)
  })
})
