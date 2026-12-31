"use client"

import type { ReactNode } from "react"
import { useT } from "@/i18n/useT"
import { NoAccessPicture } from "@ui/state-pictures/StatePicture"
import { PageOutline } from "@ui/page-outline/PageOutline"
import { cn } from "@/utils/cn"

// The one "no rights" block for a page or a section: the locked picture, title, one line, in the exact centre of its block.
export function NoAccess({ message, className, action }: { message?: string; className?: string; action?: ReactNode }) {
  const t = useT()
  return (
    <div data-no-access role="status" className={cn("flex h-full min-h-64 flex-col items-center justify-center gap-3 px-4 py-8 text-center", className)}>
      <NoAccessPicture />
      <PageOutline kind="shield" />
      <h2 className="text-base font-semibold text-foreground">{t("admin.noAccess.title")}</h2>
      <p className="max-w-md text-sm text-muted-foreground">{message ?? t("admin.noAccess.body")}</p>
      {action}
    </div>
  )
}
