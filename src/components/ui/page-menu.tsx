"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { Download, MoreHorizontal } from "lucide-react"
import { Button } from "@/components/ui/button"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu"
import { Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { errorOr } from "@/i18n/apiError"

/** The "⋯" of a page, left of its main button: the rare actions of the whole page, today the export. */
export function PageMenu({ onExport, disabled }: { onExport: () => Promise<void>; disabled?: boolean }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  async function run() {
    setBusy(true)
    try { await onExport() } catch (err) { toast.error(errorOr(err, t("ui.pageMenu.exportError"))) } finally { setBusy(false) }
  }
  if (busy) return <Button type="button" variant="outline" disabled className="gap-2"><Spinner size="sm" label={t("busy.exporting")} />{t("busy.exporting")}</Button>
  return <DropdownMenu>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" size="icon" aria-label={t("ui.pageMenu")}><MoreHorizontal aria-hidden="true" className="h-4 w-4" /></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="min-w-48">
      <DropdownMenuItem disabled={disabled} onSelect={() => void run()}><Download aria-hidden="true" className="mr-2 h-4 w-4 text-muted-foreground" />{t("ui.pageMenu.export")}</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
}
