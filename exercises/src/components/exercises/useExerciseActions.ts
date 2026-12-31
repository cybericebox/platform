"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState, type Dispatch, type SetStateAction } from "react"
import { useRouter } from "next/navigation"
import {
  archiveExercise, deleteExercise, getExerciseUsage, unarchiveExercise, type ExerciseUsageEvent,
} from "@/api/exercises/catalog"
import { createCheckpoint, isStoredVersionId, publishDraft, restoreVersion } from "@/api/exercises/versions"
import { toast } from "@/components/ui/toast"
import type { EditorPosition } from "@/lib/editorPosition"
import { ERR_EXERCISE_IN_USE, deviceErrorTarget, exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { deviceSectionOf, positionForDraftIssue } from "@/lib/exerciseErrorNavigation"
import { forgetServerErrors, placeServerFieldError } from "@/lib/editor/serverErrorTarget"
import { exerciseHref } from "@/lib/exerciseRoutes"
import { richTextHasContent } from "@/lib/hintText"
import { draftSchema, identitySchema } from "@/lib/exerciseSchemas"
import { draftIssues, type EditorIssue } from "@/lib/editor/issues"
import { publishWarningText } from "@/lib/publishWarningText"
import type { PublishWarning } from "@/api/exercises/publishWarnings"
import type { ExerciseEditor } from "./useExerciseEditor"

export type DeployTarget = {
  exerciseId: string
  versionId: string
  variantId: string
}

export type UseExerciseActionsOptions = {
  editor: ExerciseEditor
  canWrite: boolean
  canDelete: boolean
  setMode: (mode: "view" | "edit") => void
  setPosition: Dispatch<SetStateAction<EditorPosition>>
  focusField: (path: PropertyKey[]) => void
  /** Lets the next programmatic navigation past the leave guard. */
  allowNavigation: () => void
  /** The publish check found invalid fields: the page shows the list “Fix before publishing”. */
  onIssues?: (issues: EditorIssue[]) => void
}

export function useExerciseActions({
  editor, canWrite, canDelete, setMode, setPosition, focusField, allowNavigation, onIssues,
}: UseExerciseActionsOptions) {
  const t = useT()
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  // Which action keeps it busy, so that action's button can name it (“Publishing”).
  const [running, setRunning] = useState<string | null>(null)
  const [confirmError, setConfirmError] = useState("")
  const [usage, setUsage] = useState<{ exerciseId: string; events: ExerciseUsageEvent[]; others: number } | null>(null)
  const exerciseId = editor.exercise?.ID ?? null

  useEffect(() => {
    if (!exerciseId || !canDelete) return
    let cancelled = false
    getExerciseUsage(exerciseId)
      .then((result) => { if (!cancelled) setUsage({ exerciseId, events: result.Events, others: result.OtherEvents ?? 0 }) })
      .catch(() => undefined)
    return () => { cancelled = true }
  }, [exerciseId, canDelete])

  /**
   * Busy from the first moment (before the flush), so confirm buttons disable at once
   * and a double click can't start the action twice. With `flushFirst`, unsaved edits
   * are saved first; an action returning false reports "not done" without a toast.
   * With `inline` the failure goes to `confirmError` for the open ConfirmDialog.
   */
  async function run(action: () => Promise<boolean | void>, flushFirst = false, inline = false, name: string | null = null): Promise<boolean> {
    setBusy(true)
    setRunning(name)
    if (inline) setConfirmError("")
    try {
      if (flushFirst && !(await flushOrWarn(inline))) return false
      return (await action()) !== false
    } catch (cause) {
      if (inline) setConfirmError(exerciseErrorMessage(cause))
      else toast.error(exerciseErrorMessage(cause))
      return false
    } finally {
      setBusy(false)
      setRunning(null)
    }
  }

  async function flushOrWarn(inline = false): Promise<boolean> {
    const report = (message: string) => { if (inline) setConfirmError(message); else toast.error(message) }
    // An invalid identity is never sent, so flush() would report "not saved";
    // point the user at the field instead of a misleading save-failed toast.
    const identity = identitySchema.safeParse(editor.identityForm.getValues())
    if (!identity.success) {
      if (canWrite) setMode("edit")
      await editor.identityForm.trigger()
      setPosition((current) => ({ ...current, tab: "general" }))
      focusField(identity.error.issues[0]?.path ?? [])
      report(t("admin.exPage.toast.invalidName"))
      return false
    }
    const ok = await editor.autosave.flush()
    if (ok) return true
    // A failed save whose error sits beside its field (placed by the editor) says what is wrong: show where, no generic toast.
    const placed = editor.saveErrorIssues()
    if (placed.length === 0 || inline) { report(t("admin.exPage.toast.saveFailed")); return false }
    if (canWrite) setMode("edit")
    if (onIssues) onIssues(placed)
    else { setPosition((current) => positionForDraftIssue(current, editor.draftForm.getValues(), placed[0].path)); focusField(placed[0].path) }
    return false
  }

  async function publish(): Promise<void> {
    if (!exerciseId) return
    await run(async () => {
      forgetServerErrors(editor.draftForm)
      const valid = await editor.draftForm.trigger()
      const values = editor.draftForm.getValues()
      const missingDescriptions = values.Variants.flatMap((variant, vi) => variant.Tasks.flatMap((task, ti) =>
        task.Kind === "theory" || richTextHasContent(task.Description) ? [] : [`Variants.${vi}.Tasks.${ti}.Description` as const]))
      for (const path of missingDescriptions) editor.draftForm.setError(path, { type: "required", message: t("admin.ex.err.taskDescriptionRequired") })
      const missingDifficulties = values.Variants.flatMap((variant, vi) => variant.Tasks.flatMap((task, ti) =>
        task.Kind === "theory" || task.Difficulty ? [] : [`Variants.${vi}.Tasks.${ti}.Difficulty` as const]))
      for (const path of missingDifficulties) editor.draftForm.setError(path, { type: "required", message: t("ed.b.val.difficultyRequired") })
      const missing = [...missingDifficulties, ...missingDescriptions]
      if (!valid || missing.length > 0) {
        if (canWrite) setMode("edit")
        const issues = draftIssues(values)
        if (onIssues && issues.length > 0) {
          // The list only navigates; every message also sits beside its own field.
          onIssues(issues)
          return false
        }
        const parsed = draftSchema.safeParse(values)
        const issue = parsed.success ? missing[0] ? { path: missing[0].split(".").map((part) => /^\d+$/.test(part) ? Number(part) : part) } : null : parsed.error.issues[0]
        setPosition((current) => issue ? positionForDraftIssue(current, values, issue.path) : { ...current, tab: "variants" })
        if (issue) focusField(issue.path)
        toast.error(t("admin.exPage.toast.invalid"))
        return false
      }
      let warnings: PublishWarning[]
      try {
        warnings = (await publishDraft(exerciseId)).Warnings ?? []
      } catch (cause) {
        if (showDeviceError(cause)) return false
        // A document error that names its field (23105, 23506, 23519 …) goes beside that field and into the problems list.
        const placed = placeServerFieldError(cause, editor.draftForm)
        if (!placed) throw cause
        if (canWrite) setMode("edit")
        if (onIssues) onIssues(placed)
        else { setPosition((current) => positionForDraftIssue(current, editor.draftForm.getValues(), placed[0].path)); focusField(placed[0].path) }
        return false
      }
      await editor.reloadWorkingCopy()
      toast.success(t("admin.exPage.toast.published"))
      // Published all the same: each warning is a note for the author, not an error.
      for (const warning of warnings) toast.warning(publishWarningText(warning))
    }, true, false, "publish")
  }

  /**
   * 22831: a linked variant's own image is not a valid reference (context: the variant's 1-based position and the
   * device name). The error goes beside that device's image field, which opens.
   */
  function showDeviceError(cause: unknown): boolean {
    const target = deviceErrorTarget(cause, editor.draftForm.getValues("Variants"))
    if (!target) return false
    const { variantIndex, deviceIndex, field } = target
    const section = deviceSectionOf(field.split(".")[0], undefined, editor.draftForm.getValues(`Variants.${variantIndex}.Topology.Devices.${deviceIndex}.Profile`))
    const devices = editor.draftForm.getValues(`Variants.${variantIndex}.Topology.Devices`)
    editor.draftForm.setError(`Variants.${variantIndex}.Topology.Devices.${deviceIndex}.${field}` as never, { type: "server", message: exerciseErrorMessage(cause) })
    if (canWrite) setMode("edit")
    setPosition((current) => ({ ...current, tab: "infrastructure", variant: variantIndex, infraView: "diagram", openNode: devices[deviceIndex].ID, deviceSection: section, topologySection: `device:${devices[deviceIndex].ID}`, devicePanel: "basic" }))
    toast.error(exerciseErrorMessage(cause))
    return true
  }

  async function snapshot(note: string): Promise<boolean> {
    if (!exerciseId) return false
    return run(async () => {
      await createCheckpoint(exerciseId, note)
      toast.success(t("admin.exPage.toast.snapshot"))
    }, true)
  }

  async function revert(): Promise<boolean> {
    const publishedId = editor.exercise?.PublishedVersionID
    if (!exerciseId || !publishedId) return false
    return run(async () => {
      await restoreVersion(exerciseId, publishedId)
      await editor.reloadWorkingCopy()
      toast.success(t("admin.exPage.toast.reverted"))
    }, true, true)
  }

  // Asked first (it replaces the working copy): a failure stays in the confirmation.
  async function restore(versionId: string): Promise<boolean> {
    if (!exerciseId || !isStoredVersionId(versionId)) return false
    return run(async () => {
      await restoreVersion(exerciseId, versionId)
      toast.success(t("admin.exPage.toast.restored"))
      allowNavigation()
      router.push(exerciseHref(exerciseId))
    }, false, true, "restore")
  }

  async function archive(): Promise<boolean> {
    if (!exerciseId) return false
    return run(async () => {
      editor.setExercise(await archiveExercise(exerciseId))
      setMode("view")
      toast.success(t("admin.exPage.toast.archived"))
    }, true, true)
  }

  async function unarchive(): Promise<void> {
    if (!exerciseId) return
    await run(async () => {
      editor.setExercise(await unarchiveExercise(exerciseId))
      toast.success(t("admin.exPage.toast.unarchived"))
    }, false, false, "unarchive")
  }

  async function remove(): Promise<boolean> {
    if (!exerciseId) return false
    setBusy(true)
    setConfirmError("")
    try {
      await editor.autosave.flush()
      await deleteExercise(exerciseId)
      toast.success(t("admin.exPage.toast.deleted"))
      allowNavigation()
      router.push("/")
      return true
    } catch (cause) {
      setConfirmError(exerciseErrorMessage(cause))
      // 409 without an event list: someone attached the exercise meanwhile — refresh the usage.
      if (exerciseErrorCode(cause) === ERR_EXERCISE_IN_USE) {
        const result = await getExerciseUsage(exerciseId).catch(() => null)
        if (result) setUsage({ exerciseId, events: result.Events, others: result.OtherEvents ?? 0 })
      }
      return false
    } finally {
      setBusy(false)
    }
  }

  async function test(variantIndex: number): Promise<DeployTarget | null> {
    if (!exerciseId || !(await flushOrWarn())) return null
    const variant = editor.draftForm.getValues(`Variants.${variantIndex}`)
    const versionId = editor.getDraftVersionId()
    if (!variant?.ID || !versionId) {
      toast.error(t("admin.exPage.toast.saveFailed"))
      return null
    }
    return { exerciseId, versionId, variantId: variant.ID }
  }

  async function done(): Promise<void> {
    if (await flushOrWarn()) setMode("view")
  }

  async function openVersion(versionId: string | null): Promise<void> {
    if (!exerciseId) return
    await editor.autosave.flush()
    router.push(exerciseHref(exerciseId, versionId))
  }

  return {
    busy,
    running,
    confirmError,
    clearConfirmError: () => setConfirmError(""),
    usageEvents: usage && usage.exerciseId === exerciseId ? usage.events : [],
    otherEvents: usage && usage.exerciseId === exerciseId ? usage.others : 0,
    publish, snapshot, revert, restore, archive, unarchive, remove, test, done, openVersion,
  }
}
