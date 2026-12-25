"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { useRouter } from "next/navigation"
import { Download, MoreHorizontal, type LucideIcon } from "lucide-react"
import { CREST_SRC } from "@/components/brand/Logo"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorOr } from "@/i18n/apiError"

export type PageMenuItem = { label: string; icon: LucideIcon; danger?: boolean } & ({ href: string } | { onSelect: () => void })

/** The "⋯" of a page, left of its main button: the rare actions of the whole page and the export. */
export function PageMenu({ onExport, disabled, items = [] }: { onExport?: () => Promise<void>; disabled?: boolean; items?: readonly (PageMenuItem | false)[] }) {
  const t = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try { await onExport?.() } catch (err) { toast.error(errorOr(err, t("ui.pageMenu.exportError"))) } finally { setBusy(false) }
  }
  const shown = items.filter((item): item is PageMenuItem => !!item)
  if (!onExport && shown.length === 0) return null
  if (busy) return <Button type="button" variant="outline" disabled className="gap-2"><Spinner size="sm" label={t("busy.exporting")} />{t("busy.exporting")}</Button>
  return <>
  {/* The export turns this menu into a busy button: its crest is loaded beforehand, so it is there at once. */}
  {/* eslint-disable-next-line @next/next/no-img-element -- static export, unoptimized images */}
  {onExport && <img src={CREST_SRC} alt="" hidden />}
  <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" size="icon" aria-label={t("ui.pageMenu")}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-48">
      {shown.map((item) => <DropdownMenuItem key={item.label} className={item.danger ? "text-destructive focus:text-destructive" : undefined}
        onSelect={() => { if ("href" in item) router.push(item.href); else item.onSelect() }}>
        <item.icon aria-hidden="true" className={item.danger ? "mr-2 h-4 w-4" : "mr-2 h-4 w-4 text-muted-foreground"} />{item.label}</DropdownMenuItem>)}
      {onExport && <DropdownMenuItem disabled={disabled} onSelect={() => void run()}><Download aria-hidden="true" className="mr-2 h-4 w-4 text-muted-foreground" />{t("ui.pageMenu.export")}</DropdownMenuItem>}
    </DropdownMenuContent>
  </DropdownMenu>
  </>
}
