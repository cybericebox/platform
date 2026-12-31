import type { ExercisePermissions } from "@/api/exercises/catalog"

const NOTHING: ExercisePermissions = {
  CanRead: false, CanEdit: false, CanPublish: false, CanDelete: false, CanManageAccess: false, CanPropose: false, CanExport: false,
  CanViewFlags: false, CanCopy: false, CanArchive: false, CanTest: false, CanViewUsage: false, CanUse: false, CanRequestResources: false, CanDownloadFiles: false, CanViewDraft: false,
}

/** What the server answers on one module for each role given on it (internal/authz/rights/sets.go of the backend). */
export const MODULE_ROLE_PERMISSIONS = {
  module_owner: { ...NOTHING, CanViewDraft: true, CanRead: true, CanEdit: true, CanPublish: true, CanDelete: true, CanManageAccess: true, CanViewAccess: true, CanShareAccess: true, CanHandOver: true, CanExport: true, CanViewFlags: true, CanCopy: true, CanArchive: true, CanTest: true, CanViewUsage: true, CanUse: true, CanRequestResources: true, CanDownloadFiles: true },
  catalog_editor: { ...NOTHING, CanViewAccess: true, CanViewDraft: true, CanRead: true, CanEdit: true, CanPublish: true, CanViewFlags: true, CanArchive: true, CanTest: true, CanUse: true, CanRequestResources: true, CanDownloadFiles: true },
  catalog_reader: { ...NOTHING, CanViewDraft: true, CanRead: true, CanUse: true },
  module_uses: { ...NOTHING, CanUse: true },
} satisfies Record<string, ExercisePermissions>
