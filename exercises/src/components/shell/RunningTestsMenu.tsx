"use client"

import { useT } from "@/i18n/useT"
import { Server } from "lucide-react"

import { timeLeft } from "@/components/exercises/RunningLabsDialog"
import { Button } from "@/components/ui/button"
import { useMyLabs } from "./MyLabs"

export { timeLeft }

/**
 * The bar's indicator of the person's running test labs on a screen without the side menu: "Running labs: N", which
 * opens the list. Hidden with none.
 */
export function RunningTestsMenu() {
  const t = useT()
  const { items, count, open } = useMyLabs()
  if (items.length === 0) return null
  // A lab whose lease is over only waits to be ended: it is listed, but not counted as running.
  const label = count > 0 ? t("admin.exTest.running", { n: count }) : t("admin.exTest.endingLabs", { n: items.length })
  return <Button type="button" variant="outline" data-running-tests onClick={open}>
    <Server aria-hidden="true" size={16} className="md:mr-1.5" />
    {/* On a phone the label is for screen readers only: the count stays visible beside the icon. */}
    <span data-running-count aria-hidden="true" className="ml-1 tabular-nums md:hidden">{count > 0 ? count : items.length}</span>
    <span className="sr-only md:not-sr-only">{label}</span>
  </Button>
}
