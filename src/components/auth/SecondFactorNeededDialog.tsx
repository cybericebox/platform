"use client"
import { useEffect, useState } from "react"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { t } from "@/i18n/t"
import { idOrigin } from "@/lib/origins"
import { registerSecondFactorNeeded } from "@/lib/secondFactorNeeded"

/** "Add a second factor", with the way to the security of the account on ID. Mounted once, in the root layout. */
export function SecondFactorNeededDialog() {
  const [open, setOpen] = useState(false)
  useEffect(() => registerSecondFactorNeeded(() => setOpen(true)), [])
  return <ConfirmDialog open={open} title={t("stepUp.factor.title")} description={t("stepUp.factor.body")}
    cancelLabel={t("stepUp.factor.close")} confirmLabel={t("stepUp.factor.open")} onCancel={() => setOpen(false)}
    onConfirm={() => { setOpen(false); window.open(`${idOrigin}/profile/?tab=security`, "_blank", "noopener") }} />
}
