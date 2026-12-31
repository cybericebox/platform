"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { useRouter } from "next/navigation"

import { duplicateExercise } from "@/api/exercises/catalog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { t } from "@/i18n/t"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref } from "@/lib/exerciseRoutes"
import { toast } from "@/components/ui/toast"

/** The longest name of a module (the server's limit). */
const MAX_NAME = 50

/** «<name> (копія)», the name cut so that the whole stays within the limit. */
export function copyName(name: string): string {
  const characters = [...name]
  let full = t("exercises.duplicate.name", { name })
  while ([...full].length > MAX_NAME && characters.length) {
    characters.pop()
    full = t("exercises.duplicate.name", { name: characters.join("").trimEnd() })
  }
  return full
}

/** The question before a module is copied; the copy opens when it is made. */
export function DuplicateDialog({ module, onClose }: { module: { ID: string; Name: string }; onClose: () => void }) {
  const t = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  async function copy() {
    setBusy(true)
    setError("")
    try {
      const created = await duplicateExercise(module.ID, copyName(module.Name))
      onClose()
      toast.success(t("exercises.answers.duplicated"))
      router.push(exerciseHref(created.ID))
    } catch (failure) {
      setError(exerciseErrorMessage(failure))
      setBusy(false)
    }
  }

  return <ConfirmDialog open title={t("exercises.duplicate.title")} description={t("exercises.duplicate.description", { name: module.Name })}
    confirmLabel={t("exercises.duplicate.confirm")} busyLabel={t("exercises.duplicate.busy")} busy={busy} error={error || undefined} onCancel={onClose} onConfirm={() => void copy()} />
}
