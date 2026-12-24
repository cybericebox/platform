import { describe, expect, it } from 'vitest'
import type { ExerciseAccess } from '@/api/exercises/access'
import {
  accessFromRbac, canCreateExercise, defaultOwner, editorPermissions, hasCatalogAccess, infrastructureAllowed,
  isReadOnlyCatalogView, ownerOptions,
} from './exerciseRights'

const ev = (ID: string, CanWrite = true, InfrastructureAllowed = true) => ({ ID, Name: `Event ${ID}`, Tag: ID, CanWrite, InfrastructureAllowed })
const admin: ExerciseAccess = { IsAdmin: true, CanCreateCatalog: true, CanPublish: true, CanDelete: true, CanExport: true, CanImport: true, HasModuleGrants: false, Events: [] }
const manager: ExerciseAccess = { IsAdmin: false, CanCreateCatalog: false, CanPublish: false, CanDelete: false, CanExport: false, CanImport: false, HasModuleGrants: false, Events: [ev('a'), ev('b', false), ev('c', true, false)] }
const viewer: ExerciseAccess = { ...manager, Events: [ev('b', false)] }
const allow = () => true
const deny = () => false

const none: ExerciseAccess = { IsAdmin: false, CanCreateCatalog: false, CanPublish: false, CanDelete: false, CanExport: false, CanImport: false, HasModuleGrants: false, Events: [] }

describe('exercise rights', () => {
  it('keeps the catalog closed without a single right about modules', () => {
    expect(hasCatalogAccess(none)).toBe(false)
  })

  it.each(['IsAdmin', 'CanCreateCatalog', 'CanPublish', 'CanDelete', 'CanExport', 'CanImport', 'HasModuleGrants'] as const)('opens the catalog for %s alone', (right) => {
    expect(hasCatalogAccess({ ...none, [right]: true })).toBe(true)
  })

  it('opens the catalog for a place in an event, also one that only reads', () => {
    expect(hasCatalogAccess({ ...none, Events: [ev('a', false)] })).toBe(true)
  })

  it('derives admin rights from RBAC when /access is unavailable', () => {
    expect(accessFromRbac((p) => p === 'exercises.read')).toMatchObject({ IsAdmin: true, CanCreateCatalog: false, Events: [] })
  })

  it('lets admins create in the catalog and managers only in writable events', () => {
    expect(canCreateExercise(admin)).toBe(true)
    expect(canCreateExercise(manager)).toBe(true)
    expect(canCreateExercise(viewer)).toBe(false)
    expect(ownerOptions(manager, 'Catalog').map((o) => o.value)).toEqual(['a', 'c'])
    expect(ownerOptions({ ...admin, Events: [ev('a')] }, 'Catalog').map((o) => o.value)).toEqual(['', 'a'])
  })

  it('picks the requested writable event, else catalog for admins, else the only event', () => {
    expect(defaultOwner(manager, 'c')).toBe('c')
    expect(defaultOwner(manager, 'b')).toBeNull()
    expect(defaultOwner(manager, null)).toBeNull()
    expect(defaultOwner({ ...manager, Events: [ev('a')] }, null)).toBe('a')
    expect(defaultOwner(admin, 'x')).toBe('')
  })

  it('knows whether an owner event allows infrastructure', () => {
    expect(infrastructureAllowed(manager, 'c')).toBe(false)
    expect(infrastructureAllowed(manager, 'a')).toBe(true)
    expect(infrastructureAllowed(manager, null)).toBe(true)
    expect(infrastructureAllowed(admin, 'unknown')).toBe(true)
  })

  it('shows catalog exercises read-only to non-admins', () => {
    expect(isReadOnlyCatalogView(manager, { Scope: 'catalog', Permissions: null })).toBe(true)
    expect(isReadOnlyCatalogView(manager, { Scope: 'event', Permissions: null })).toBe(false)
    expect(isReadOnlyCatalogView(admin, { Scope: 'catalog', Permissions: null })).toBe(false)
    expect(isReadOnlyCatalogView(null, { Scope: 'catalog', Permissions: null })).toBe(false)
  })

  it('uses server permissions, then RBAC', () => {
    const Permissions = { CanRead: true, CanViewFlags: true, CanCopy: true, CanArchive: true, CanTest: true, CanViewUsage: true, CanUse: true, CanRequestResources: true, CanDownloadFiles: true, CanEdit: true, CanPublish: false, CanDelete: false, CanManageAccess: false, CanPropose: true, CanExport: false }
    expect(editorPermissions({ Scope: 'event', Permissions }, manager, deny)).toEqual({
      write: true, publish: false, delete: false, export: false, manageAccess: false, propose: true, archive: true, test: true, requestResources: true, downloadFiles: true, viewUsage: true,
    })
    // What the person holds on a catalog module decides, admin or not.
    expect(editorPermissions({ Scope: 'catalog', Permissions }, manager, deny).write).toBe(true)
    expect(editorPermissions({ Scope: 'catalog', Permissions: null }, null, allow)).toMatchObject({ write: true, publish: true, manageAccess: true, propose: false })
    expect(editorPermissions(null, manager, deny)).toMatchObject({ write: true, publish: false })
    expect(editorPermissions(null, viewer, allow).write).toBe(false)
  })
})
