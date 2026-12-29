"use client"

import { useState } from "react"
import { useRouter } from "next/navigation"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu"
import { Download, MoreHorizontal, type LucideIcon } from "lucide-react"
import { EventButton } from "@/components/ui/EventButton"
import { toastFailure } from "@/components/ui/toastApiError"
import { useT } from "@/i18n/useT"

export type PageMenuItem = { label: string; icon: LucideIcon; danger?: boolean } & ({ href: string } | { onSelect: () => void })

/** The "⋯" of a page, left of its main button: the rare actions of the whole page and the export. */
export function PageMenu({ onExport, disabled, items = [] }: { onExport?: () => Promise<void>; disabled?: boolean; items?: readonly (PageMenuItem | false)[] }) {
  const t = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try { await onExport?.() } catch (err) { toastFailure(err, t("ui.pageMenu.exportError")) } finally { setBusy(false) }
  }
  const shown = items.filter((item): item is PageMenuItem => !!item)
  if (!onExport && shown.length === 0) return null
  if (busy) return <EventButton className="ib-btn" busy busyLabel={t("ui.busy.exporting")}>{t("ui.pageMenu.export")}</EventButton>
  return <DropdownMenu.Root>
    <DropdownMenu.Trigger asChild>
      <button type="button" className="ib-icon-btn ib-icon-btn--outline" aria-label={t("ui.pageMenu")}><MoreHorizontal size={16} aria-hidden="true" /></button>
    </DropdownMenu.Trigger>
    <DropdownMenu.Portal>
      <DropdownMenu.Content align="end" sideOffset={4} className="ib-listbox">
        {shown.map((item) => <DropdownMenu.Item key={item.label} className={`ib-listbox__opt event-select__option${item.danger ? " text-(--ib-danger)" : ""}`}
          onSelect={() => { if ("href" in item) router.push(item.href); else item.onSelect() }}>
          <item.icon size={16} aria-hidden="true" />{item.label}</DropdownMenu.Item>)}
        {onExport && <DropdownMenu.Item className="ib-listbox__opt event-select__option" disabled={disabled} onSelect={() => void run()}><Download size={16} aria-hidden="true" />{t("ui.pageMenu.export")}</DropdownMenu.Item>}
      </DropdownMenu.Content>
    </DropdownMenu.Portal>
  </DropdownMenu.Root>
}