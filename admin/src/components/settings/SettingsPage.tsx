"use client"

import { useCallback, useState, type ReactNode } from "react"
import { PageMenu } from "@ui/page/PageMenu"
import { useT } from "@/i18n/useT"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { SaveButton } from "@/components/ui/save-button"
import { useRole } from "@/lib/useRole"
import { SettingsSave, type SettingsPart } from "./settingsSave"
import { usePathname } from "next/navigation"
import { routeTitleKey } from "@/components/shell/routeTitles"

const DEFAULT_PERM = ["platform.settings.read"] as const

/**
 * One settings page (its own item of the side menu): the title with the one "Save" stays, its cards scroll under it.
 * "Save" saves only the changed cards; what a card could not save is said at that card.
 */
export function SettingsPage({ children, perm = DEFAULT_PERM }: { children: ReactNode; /** Any of them opens the page. */ perm?: readonly string[] }) {
  const t = useT()
  const pathname = usePathname() ?? ""
  const { can } = useRole()
  const canWrite = can("platform.settings.write")
  const [parts, setParts] = useState<ReadonlyMap<string, SettingsPart>>(new Map())
  const tell = useCallback((id: string, part: SettingsPart | null) => setParts((held) => {
    const next = new Map(held)
    if (part) next.set(id, part)
    else next.delete(id)
    return next
  }), [])
  const changed = [...parts.values()].filter((part) => part.dirty)
  const busy = [...parts.values()].some((part) => part.busy)

  function save() {
    changed.filter((part) => part.canSave).forEach((part) => part.save())
    // The card that refused may be out of sight: bring its first field with an error into view.
    setTimeout(() => document.querySelector("[data-settings-cards] [aria-invalid='true']")?.scrollIntoView?.({ block: "center" }), 0)
  }

  if (!perm.some(can)) return <NoAccess message={t("admin.settings.noAccess")} />

  return (
    <div className="ib-index">
      <PageHeader title={t(routeTitleKey(pathname) ?? "admin.nav.settings")} onTitleLine="always" actions={canWrite && <>
        {changed.length > 0 && <PageMenu label={t("admin.settings.more")} items={[{ key: "cancel", label: t("admin.settings.cancelAll"), disabled: busy, onSelect: () => changed.forEach((part) => part.cancel()) }]} />}
        <SaveButton type="button" dirty={changed.some((part) => part.canSave)} busy={busy} onClick={save}>{t("admin.settings.save")}</SaveButton>
      </>} />
      <SettingsSave.Provider value={tell}>
        <div data-settings-cards className="relative flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pb-1 [&>*]:shrink-0">{children}</div>
      </SettingsSave.Provider>
    </div>
  )
}
