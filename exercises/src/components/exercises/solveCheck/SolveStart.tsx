"use client"

import { useState } from "react"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { useT } from "@/i18n/useT"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"

/**
 * The question before a check of a module by solving it: it raises a stand and spends tokens, so it is never started without
 * the person's word. `start` resolves to false when something else has told why nothing was started.
 */
export function SolveStartDialog({ open, start, onClose }: { open: boolean; start: () => Promise<boolean>; onClose: () => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const close = () => { if (!busy) { setError(""); onClose() } }
  async function confirm() {
    setBusy(true)
    setError("")
    try {
      if (await start()) toast.success(t("exercises.solve.started"))
      onClose()
    } catch (cause) {
      setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }
  return <ConfirmDialog open={open} title={t("exercises.solve.confirm.title")} description={`${t("exercises.solve.confirm.text")} ${t("exercises.solve.confirm.tokens")}`}
    confirmLabel={t("exercises.solve.confirm.action")} busyLabel={t("exercises.solve.starting")} busy={busy} error={error} onCancel={close} onConfirm={() => void confirm()} />
}
