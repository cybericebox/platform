import { describe, expect, it } from "vitest"
import { normalizeAccess } from "@/api/exercises/access"
import { MODULE_ROLE_PERMISSIONS } from "@/test/modulePermissions"
import { canDuplicate, editorPermissions, hasCatalogAccess, isReadOnlyCatalogView } from "./exerciseRights"

// A person with no platform role and no event: only grants on modules.
const granted = normalizeAccess({ HasModuleGrants: true })
const card = (role: keyof typeof MODULE_ROLE_PERMISSIONS) => ({ Scope: "catalog" as const, OwnerEventID: null, Permissions: MODULE_ROLE_PERMISSIONS[role] })
const no = () => false

describe("a person whose only right is a grant on a module", () => {
  it("enters the catalog; without a grant, a role or an event they do not", () => {
    expect(hasCatalogAccess(granted)).toBe(true)
    expect(hasCatalogAccess(normalizeAccess({}))).toBe(false)
  })

  it.each([
    ["module_owner", false, { write: true, publish: true, delete: true, export: true, manageAccess: true, archive: true, test: true, requestResources: true, downloadFiles: true, viewUsage: true }],
    ["catalog_editor", false, { write: true, publish: true, delete: false, export: false, manageAccess: false, archive: true, test: true, requestResources: true, downloadFiles: true, viewUsage: false }],
    ["catalog_reader", true, { write: false, publish: false, delete: false, export: false, manageAccess: false, archive: false, test: false, requestResources: false, downloadFiles: false, viewUsage: false }],
    ["module_uses", true, { write: false, publish: false, delete: false, export: false, manageAccess: false, archive: false, test: false, requestResources: false, downloadFiles: false, viewUsage: false }],
  ] as const)("does on the module what %s holds", (role, readOnly, expected) => {
    expect(isReadOnlyCatalogView(granted, card(role))).toBe(readOnly)
    expect(editorPermissions(card(role), granted, no)).toMatchObject(expected)
    // A copy is a new module: that takes a platform right, whatever is held on this one.
    expect(canDuplicate(card(role), granted)).toBe(false)
  })
})
