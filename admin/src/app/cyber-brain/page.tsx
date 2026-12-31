"use client"

import { BRAIN_RIGHT } from "@/api/brain"
import { BrainPage } from "@/components/brain/BrainPage"
import { NoAccess } from "@/components/rbac/NoAccess"
import { LoadingArea } from "@/components/ui/spinner"
import { useT } from "@/i18n/useT"
import { useAccess } from "@/lib/access"

export default function Page() {
  const t = useT()
  const { status, has } = useAccess()
  if (status === "loading") return <LoadingArea className="h-full" label={t("admin.loading")} />
  return has(BRAIN_RIGHT) ? <BrainPage /> : <NoAccess message={t("admin.brain.noAccess")} />
}
