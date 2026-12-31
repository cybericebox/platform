"use client"

import { useLang, useT } from "@/i18n/useT"
import { forgetServerErrors, placeServerFieldError, registerServerErrorMemory, settleChangedServerErrors, withServerErrors, type ServerErrorMemory } from "@/lib/editor/serverErrorTarget"
import type { EditorIssue } from "@/lib/editor/issues"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { retranslateErrors } from "@/lib/retranslateErrors"
import { useForm, type Resolver, type UseFormReturn } from "react-hook-form"
import { zodResolver } from "@hookform/resolvers/zod"
import { ApiError } from "@/api/client"
import { createExercise, getExercise, updateExercise, updateExerciseKeepalive, type Exercise } from "@/api/exercises/catalog"
import { getDraft, getVersion, isStoredVersionId, saveDraft, saveDraftKeepalive, type Version } from "@/api/exercises/versions"
import { toast } from "@/components/ui/toast"
import { ERR_EXERCISE_MODIFIED, draftConflictOf, exerciseErrorCode, exerciseErrorMessage, type DraftConflict } from "@/lib/exerciseErrors"
import {
  draftSchema, emptyDraft, identitySchema, toDraftFormValues, toSaveDraftInput,
  type DraftFormValues, type IdentityFormValues,
} from "@/lib/exerciseSchemas"
import {
  applyPendingSecrets, clearPendingChanges, collectPendingSecrets, flushPendingSealing, hasDraftContent, lostSecrets, markPendingBaseline, mergePendingDraft, movePendingChanges, openPendingSecrets, pendingBufferKey,
  pendingSecretFills, pendingWriteLosesSecrets, readPendingChanges, writePendingChanges, type OpenedSecrets, type PendingChanges,
} from "@/lib/exercisePendingBuffer"
import { clientKeyFills, ensureClientKeys } from "@/lib/clientKeys"
import { currentDraftKey, draftKeyState, startDraftKey, subscribeDraftKey } from "@/lib/draftKey"
import { sweepExpiredDrafts } from "@/lib/pendingExpiry"
import { capturedDraftIds, savedSecretUpdates, serverIdUpdates } from "@/lib/serverIdUpdates"
import { withLinkedMirrorMuted } from "@/lib/linkedMirrorMute"
import type { ArchiveCommitInput } from "@/api/exercises/archiveImport"
import { clearImportReplacement, readImportReplacement, replacementMarker, registerImportEditor, sameImportPlan, writeImportReplacement, type ImportReplacementMarker } from "@/lib/importReplacement"
import { useExerciseAutosave, type ExerciseAutosave } from "./useExerciseAutosave"

export type ExerciseLoadState = "loading" | "ready" | "notFound" | "error"

// A server (5xx / timeout / rate limit) or network failure is a load error with retry; a 4xx
// answer (or "nothing published") means the exercise is not there for this user.
function isLoadFailure(error: unknown): boolean {
  if (error instanceof ApiError) return error.status >= 500 || error.status === 408 || error.status === 429
  return error instanceof TypeError
}

export type UseExerciseEditorOptions = {
  exerciseId: string | null
  versionId: string | null
  editable: boolean
  canWrite: boolean
  userId: string | null
  onCreated: (exercise: Exercise) => void
  onPendingRestored: () => void
  /** Owner event of a new exercise ("" or null = catalog). Read when the exercise is created. */
  ownerEventId?: string | null
  /**
   * Decides from the loaded card whether only the published version may be read
   * (non-admins on catalog exercises: no working copy). When set, the card is
   * fetched first and the draft or the published version is loaded after it.
   */
  publishedOnly?: (exercise: Exercise) => boolean
  /** Whoever looks at it read-only reads the working copy, not the published version. */
  readsDraft?: (exercise: Exercise) => boolean
}

export type ExerciseEditor = {
  replacementActive: boolean
  replacementRecovery: ImportReplacementMarker | null
  prepareImportReplacement: () => Promise<boolean>
  cancelImportReplacement: () => void
  recordImportDispatch: (input: ArchiveCommitInput, jobID?: string) => void
  reconcileImportReplacement: () => Promise<void>
  loadState: ExerciseLoadState
  /** The failure behind loadState "error" (carries the code shown by LoadError). */
  loadError: unknown
  /** Loads again after loadState "error". */
  retryLoad: () => void
  exercise: Exercise | null
  setExercise: (exercise: Exercise) => void
  version: Version | null
  identityForm: UseFormReturn<IdentityFormValues>
  draftForm: UseFormReturn<DraftFormValues>
  autosave: ExerciseAutosave
  /** The problems a failed save put beside their fields (empty when the last save went through or its error has no place). */
  saveErrorIssues: () => EditorIssue[]
  getDraftVersionId: () => string
  reloadWorkingCopy: () => Promise<void>
  /**
   * Someone else saved, created or discarded the working copy since this editor loaded it (409, 70922): autosave stops,
   * the unsaved edits stay in the form (and the browser buffer) until the author reloads. null otherwise.
   */
  conflict: DraftConflict | null
  /** Drops the unsaved local edits and loads the current working copy (after a conflict). */
  reloadAfterConflict: () => Promise<void>
  /** Replaces the latest elevation request shown for the working copy (after a request is sent). */
  setElevation: (elevation: Version["Elevation"]) => void
  /** The published version is shown read-only (no working copy access). */
  readOnly: boolean
  /** A new task with content but no valid name yet: it lives only in this browser. */
  hasLocalDraft: () => boolean
  /** A reload now would lose something: unsaved, and not (wholly) kept in this browser. Writes what waits first. */
  reloadLoses: () => boolean
  /** Waits for the sealing under way (the moment between a secret typed and kept). */
  settleForReload: () => Promise<void>
}

/**
 * A change of one field the author edits: a value, or a list of values (answers, tags). Not an item or a list of items
 * (an append, a remove, a move, a whole task set at once): those leave the errors of the fields inside alone.
 */
function isLeafChange(value: unknown, type: string | undefined): boolean {
  if (Array.isArray(value)) return value.length > 0 ? value.every((item) => item === null || typeof item !== "object") : type === "change"
  return value === null || typeof value !== "object"
}

const secretsSignature = (draft: DraftFormValues) => JSON.stringify(collectPendingSecrets(draft))

/** The sealed part of an entry that will not be opened: another key, damaged, or a backend that hands out no key. */
function unreadableSecrets(pending: PendingChanges, opened: OpenedSecrets): boolean {
  return Boolean(pending.sealed) && (opened.status === "none" || (opened.status === "later" && draftKeyState() === "unsupported"))
}

function identityOf(exercise: Exercise, version?: Version): IdentityFormValues {
  return { Name: version?.Name ?? exercise.Name, Description: version?.Description ?? exercise.Description, Tags: version?.Tags ?? exercise.Tags }
}

// JSON object key order is not an edit (rich-text documents arrive as JSON); array order is.
function payloadSignature(value: unknown): string {
  return JSON.stringify(value, (_key, item: unknown) => {
    if (item && typeof item === "object" && !Array.isArray(item)) {
      const object = item as Record<string, unknown>
      return Object.fromEntries(Object.keys(object).sort().map((key) => [key, object[key]]))
    }
    return item
  })
}

/**
 * Thrown by save() while an invalid identity edit was held back (changed draft values
 * are still persisted): the queue reports "error" (indicator, leave guard, buffer kept). No toast —
 * the field already shows the validation message.
 */
class IdentityRejectedError extends Error {
  constructor() { super("identity rejected") }
}

/** Thrown by save() while a conflict is shown: nothing is sent until the author reloads the working copy. */
class DraftConflictPendingError extends Error {
  constructor() { super("working copy changed by someone else") }
}

/**
 * A key rotation racing the write answers 70904 (the secrets it was prepared against changed): the same write is sent
 * once more, silently. A second 70904 is a real failure.
 */
async function retryOnceIfModified<T>(write: () => Promise<T>): Promise<T> {
  try {
    return await write()
  } catch (error) {
    if (exerciseErrorCode(error) !== ERR_EXERCISE_MODIFIED) throw error
    return write()
  }
}

/** The revision a write of the working copy starts from: the loaded draft's, or "" when no working copy is stored. */
function workingCopyRevision(version: Version): string {
  return version.Status === "draft" && isStoredVersionId(version.ID) ? version.Revision ?? "" : ""
}

/** The empty working copy (Variants: []) opens like a new exercise: one empty variant. */
function workingCopyValues(version: Version): DraftFormValues {
  const values = toDraftFormValues(version)
  return values.Variants.length > 0 ? values : { ...emptyDraft(), AdminNote: values.AdminNote, Narrative: values.Narrative, ExpectedMinutes: values.ExpectedMinutes }
}

export function useExerciseEditor(options: UseExerciseEditorOptions): ExerciseEditor {
  const t = useT()
  const { exerciseId, versionId, editable, canWrite, userId } = options
  const optionsRef = useRef(options)
  optionsRef.current = options

  const [replacementActive, setReplacementActive] = useState(false)
  const [replacementRecovery, setReplacementRecovery] = useState<ImportReplacementMarker | null>(null)
  const replacementFence = useRef(false)
  useEffect(() => {
    const marker = userId && exerciseId ? readImportReplacement(userId, exerciseId) : null
    if (marker) { replacementFence.current = true; setReplacementActive(true); setReplacementRecovery(marker) }
  }, [userId, exerciseId])
  const [loadState, setLoadState] = useState<ExerciseLoadState>("loading")
  const [loadError, setLoadError] = useState<unknown>(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [exercise, setExerciseState] = useState<Exercise | null>(null)
  const authorityRevisionRef = useRef(0)
  const setExercise = useCallback((value: Exercise) => {
    authorityRevisionRef.current += 1
    setExerciseState(value)
  }, [])
  const [version, setVersion] = useState<Version | null>(null)
  // Set once a buffer is restored; the effect below marks the change against the live
  // queue. Calling markChanged() inside the load effect itself would, under StrictMode,
  // mark the queue that the simulated unmount then orphans and flushes (a duplicate create).
  const [restored, setRestored] = useState(false)
  const [readOnly, setReadOnly] = useState(false)
  const exerciseIdRef = useRef<string | null>(exerciseId)
  const draftVersionIdRef = useRef("")
  // The opaque revision of the working copy the next write starts from (the last load or acknowledged write); echoed as is.
  const revisionRef = useRef("")
  const conflictRef = useRef<DraftConflict | null>(null)
  const [conflict, setConflict] = useState<DraftConflict | null>(null)
  const savedIdentityRef = useRef("")
  const savedDraftRef = useRef<string | null>(null)
  const suppressRef = useRef(false)
  const lastSignatureRef = useRef("")
  const placedErrorsRef = useRef<string[]>([])
  const placedIssuesRef = useRef<EditorIssue[]>([])
  const lastSaveErrorRef = useRef<string | null>(null)
  const loadStartedRef = useRef(false)
  // Runs the change check a burst of edits is still waiting for (see the watch effect below).
  const checkPendingRef = useRef<() => void>(() => undefined)
  // Guards a create/save that keeps running after unmount (the autosave queue's
  // unmount-flush lets an in-flight save finish so nothing is lost) from firing
  // onCreated / setExercise for a hook instance nothing is listening to anymore —
  // onCreated typically drives a router.replace, which must not happen post-unmount.
  // Set (not just declared as) true in the effect itself, not only at useRef's initial
  // value: StrictMode's dev mount→cleanup→mount would otherwise leave this stuck at
  // `false` forever after the simulated cleanup, suppressing onCreated/setExercise for
  // the rest of the component's real lifetime.
  const mountedRef = useRef(true)
  useEffect(() => {
    mountedRef.current = true
    return () => { mountedRef.current = false }
  }, [])

  const identityForm = useForm<IdentityFormValues>({
    resolver: zodResolver(identitySchema),
    defaultValues: { Name: "", Description: "", Tags: [] },
    // The rules run when a field is left; a change clears the field's error (the watch effect below), so a corrected
    // value never stays red until the next save.
    mode: "onBlur",
  })
  const serverErrors = useRef<ServerErrorMemory>(new Map())
  const draftResolver = useMemo(() => withServerErrors(zodResolver(draftSchema) as Resolver<DraftFormValues>, serverErrors.current), [])
  const draftForm = useForm<DraftFormValues>({ resolver: draftResolver, defaultValues: emptyDraft(), mode: "onBlur" })
  // The form's control finds its memory of server field errors (placeServerFieldError).
  registerServerErrorMemory(draftForm.control, serverErrors.current)
  // A language switch: the errors on screen are made again, the values stay.
  const lang = useLang()
  useEffect(() => {
    retranslateErrors(identityForm)
    retranslateErrors(draftForm)
  }, [lang, identityForm, draftForm])

  const signature = useCallback(() => JSON.stringify([identityForm.getValues(), draftForm.getValues()]), [identityForm, draftForm])

  const rememberDraftVersion = useCallback((id: string) => { draftVersionIdRef.current = isStoredVersionId(id) ? id : "" }, [])

  // The secret values of the last buffer write (or load): a change to them is buffered at once.
  const bufferedSecretsRef = useRef(secretsSignature(emptyDraft()))

  const applyValues = useCallback((identity: IdentityFormValues, draft: DraftFormValues) => {
    suppressRef.current = true
    identityForm.reset(identity)
    // Every variant, task, device and variable row has its client key from the start (the buffer seals by them).
    draftForm.reset(ensureClientKeys(draft))
    suppressRef.current = false
    lastSignatureRef.current = signature()
    bufferedSecretsRef.current = secretsSignature(draftForm.getValues())
  }, [identityForm, draftForm, signature])

  const bufferKey = useCallback(() => userId ? pendingBufferKey(userId, exerciseIdRef.current) : null, [userId])

  // The sealed secret values of a restored buffer that could not be opened yet (no draft key): filled in when it arrives.
  const heldSecretsRef = useRef<{ key: string; pending: PendingChanges } | null>(null)

  // What a restore could not bring back: said once, the empty fields marked.
  const reportRestore = useCallback((pending: PendingChanges, unreadable: boolean, restoredMessage: string | null) => {
    const { lost, paths } = lostSecrets(draftForm.getValues(), pending, unreadable)
    if (!lost) { if (restoredMessage) toast.success(restoredMessage); return }
    for (const path of paths) draftForm.setError(path as never, { type: "manual", message: t("admin.ex.restore.enterAgain") })
    toast.warning(t(paths.length ? "admin.ex.restore.secretsLost" : "admin.ex.restore.secretsCheck"))
  }, [draftForm, t])

  // The editor opened: expired browser drafts go (anybody's), and a writer's tab fetches its draft key (kept in memory only).
  useEffect(() => {
    sweepExpiredDrafts()
    if (!userId || !canWrite) return
    startDraftKey()
  }, [userId, canWrite])

  const save = useCallback(async (): Promise<boolean> => {
    const identity = identityForm.getValues()
    const fullIdentity = identitySchema.safeParse(identity)
    let id = exerciseIdRef.current
    let identityRejected = false
    if (conflictRef.current) throw new DraftConflictPendingError()
    try {
      if (!id) {
        const name = identitySchema.shape.Name.safeParse(identity.Name)
        if (!name.success) return false
        const input = fullIdentity.success ? fullIdentity.data : { Name: name.data, Description: "", Tags: [] }
        const owner = optionsRef.current.ownerEventId
        const createdExercise = await createExercise(owner ? { ...input, OwnerEventID: owner } : input)
        id = createdExercise.ID
        exerciseIdRef.current = id
        revisionRef.current = createdExercise.DraftRevision ?? ""
        savedIdentityRef.current = JSON.stringify(input)
        // The new-task entry becomes the exercise's, its sealed secret values with it.
        if (userId) movePendingChanges(pendingBufferKey(userId, null), pendingBufferKey(userId, id), identity, draftForm.getValues())
        if (mountedRef.current) {
          setExercise(createdExercise)
          optionsRef.current.onCreated(createdExercise)
        }
      } else {
        // A valid edit compares in its parsed (trimmed) form, the one that is stored, so
        // surrounding spaces don't re-send it on every save. An invalid edit has no parsed
        // form; its raw values tell whether it differs from what is persisted.
        if (fullIdentity.success) {
          if (JSON.stringify(fullIdentity.data) !== savedIdentityRef.current) {
            const targetId = id
            const updated = await retryOnceIfModified(() => updateExercise(targetId, fullIdentity.data, revisionRef.current))
            revisionRef.current = updated.DraftRevision ?? ""
            savedIdentityRef.current = JSON.stringify(fullIdentity.data)
            rememberDraftVersion(updated.DraftVersionID ?? "")
            if (mountedRef.current) {
              setExercise(updated)
              setVersion((current) => current && { ...current, ID: updated.DraftVersionID ?? current.ID, ...fullIdentity.data, Cover: updated.Cover })
            }
          }
        } else if (JSON.stringify(identity) !== savedIdentityRef.current) {
          // Invalid identity edit: never send it, but don't report the round as "saved"
          // either — changed draft values still go out so they aren't lost, then the round
          // fails with IdentityRejectedError so the indicator shows "not saved", the
          // leave guard stays armed and the buffer (holding the invalid identity) is kept.
          identityRejected = true
        }
      }
      const payload = draftForm.getValues()
      const input = toSaveDraftInput(payload)
      if (payloadSignature(input) !== savedDraftRef.current) {
        const sent = capturedDraftIds(payload)
        const targetId = id
        const saved = await retryOnceIfModified(() => saveDraft(targetId, input, revisionRef.current))
        revisionRef.current = saved.Revision ?? ""
        // Only an acknowledged server snapshot advances the baseline, never live edits
        // made while this request was pending. Include assigned IDs for subsequent saves.
        savedDraftRef.current = payloadSignature(toSaveDraftInput(toDraftFormValues(saved)))
        rememberDraftVersion(saved.ID)
        authorityRevisionRef.current += 1
        const lastSave = { DraftRevision: saved.Revision ?? "", DraftUpdatedAt: saved.UpdatedAt || null, DraftUpdatedBy: saved.UpdatedBy ?? null, DraftUpdatedByName: saved.UpdatedByName ?? "" }
        if (mountedRef.current) setExerciseState((current) => current && { ...current, DraftVersionID: saved.ID, HasChanges: true, ...lastSave })
        // The server recounts the resources and the elevation state on every save.
        if (mountedRef.current) setVersion((current) => current && { ...current, ID: saved.ID, Cover: saved.Cover, Resources: saved.Resources, Elevation: saved.Elevation, Revision: saved.Revision, UpdatedAt: saved.UpdatedAt, UpdatedBy: saved.UpdatedBy, UpdatedByName: saved.UpdatedByName })
        // Computed before the ids are written: both guard on the variant ids that were sent.
        const secretUpdates = savedSecretUpdates(sent, saved, draftForm.getValues())
        const updates = serverIdUpdates(sent, saved, draftForm.getValues())
        if (updates.length > 0 || secretUpdates.length > 0) {
          // An edit still waiting for its check is marked first: the baseline reset below must not swallow it.
          checkPendingRef.current()
          suppressRef.current = true
          // Linked variants already hold the same ids (and secrets) as their base: no mirror pass while writing.
          withLinkedMirrorMuted(draftForm.control, () => {
            for (const update of updates) draftForm.setValue(update.path, update.value)
            for (const update of secretUpdates) draftForm.setValue(update.path, update.value)
          })
          suppressRef.current = false
          lastSignatureRef.current = signature()
        }
      }
      lastSaveErrorRef.current = null
      // A save that went through settles the field errors the server put on the document earlier.
      if (placedErrorsRef.current.length > 0) { draftForm.clearErrors(placedErrorsRef.current as never[]); placedErrorsRef.current = []; placedIssuesRef.current = []; forgetServerErrors(draftForm) }
      if (identityRejected) throw new IdentityRejectedError()
      return true
    } catch (error) {
      if (error instanceof IdentityRejectedError) throw error
      // Someone else changed the working copy: stop here, keep the edits, and say so beside the editor (no toast).
      const changed = draftConflictOf(error)
      if (changed) {
        conflictRef.current = changed
        if (mountedRef.current) setConflict(changed)
        throw error
      }
      // One toast per distinct failure reason, not one per retry: the queue retries the
      // same save on every subsequent markChanged() until it succeeds, and would
      // otherwise spam identical "not saved" toasts for a single ongoing problem
      // (409 exists, archived, modified server-side, offline, ...).
      const message = exerciseErrorMessage(error)
      const identityFields: Record<number, keyof IdentityFormValues> = { 40903: "Name", 20908: "Name", 20909: "Description", 20910: "Tags" }
      const field = identityFields[exerciseErrorCode(error) ?? 0]
      if (field) {
        identityForm.setError(field, { type: "server", message })
        throw error
      }
      // A document error that names its field (23506, 23519 …) sits beside it, like the identity ones; the save stays failed.
      const placed = placeServerFieldError(error, draftForm)
      if (placed) { placedErrorsRef.current = placed.map((issue) => issue.path.join(".")); placedIssuesRef.current = placed; throw error }
      if (lastSaveErrorRef.current !== message) {
        toast.error(message)
        lastSaveErrorRef.current = message
      }
      throw error
    }
  }, [identityForm, draftForm, signature, userId, rememberDraftVersion, setExercise])

  const autosave = useExerciseAutosave({
    save,
    isReplacementFenced: () => replacementFence.current,
    onSaved: () => {
      const id = exerciseIdRef.current
      const revision = authorityRevisionRef.current
      if (id) void getExercise(id).then((refreshed) => {
        if (replacementFence.current || !mountedRef.current || revision !== authorityRevisionRef.current) return
        // A late card from an earlier snapshot must not undo acknowledged state.
        // A matching post-save card may still supply truthful HasChanges and ACL data.
        if ((refreshed.DraftVersionID ?? "") !== draftVersionIdRef.current) return
        setExerciseState(refreshed)
      }).catch(() => undefined)
    },
    writeBuffer: () => {
      const key = bufferKey()
      if (!key) return false
      bufferedSecretsRef.current = secretsSignature(draftForm.getValues())
      return writePendingChanges(key, identityForm.getValues(), draftForm.getValues())
    },
    isUrgent: () => secretsSignature(draftForm.getValues()) !== bufferedSecretsRef.current,
    clearBuffer: () => {
      const key = bufferKey()
      if (key) clearPendingChanges(key)
    },
    sendKeepalive: () => {
      const id = exerciseIdRef.current
      // A conflict holds every write back; the browser buffer keeps the edits.
      if (!id || conflictRef.current) return
      const identity = identitySchema.safeParse(identityForm.getValues())
      if (identity.success && JSON.stringify(identity.data) !== savedIdentityRef.current) updateExerciseKeepalive(id, identity.data, revisionRef.current)
      const draft = toSaveDraftInput(draftForm.getValues())
      if (payloadSignature(draft) !== savedDraftRef.current) saveDraftKeepalive(id, draft, revisionRef.current)
    },
  })

  useEffect(() => {
    // userId can arrive asynchronously (e.g. from a session that resolves after mount).
    // Loading before it's known would restore/skip the pending buffer against the wrong
    // key; re-running once it arrives would re-fetch and reset whatever the user already
    // typed in the meantime. So: stay in "loading" until userId is known, then load
    // exactly once — loadStartedRef makes any later userId change a no-op here (a real
    // route change remounts this hook entirely via the page's key, which is the
    // supported way to point it at a different exercise/version).
    if (userId === null || loadStartedRef.current) return
    loadStartedRef.current = true
    // TS doesn't carry the narrowing above into the nested closure below; a fresh
    // const does (its type is fixed at this assignment, not re-derived from `userId`).
    const knownUserId = userId
    let cancelled = false
    let finished = false
    async function load() {
      try {
        if (!exerciseId) {
          const key = pendingBufferKey(knownUserId, null)
          let pending = readPendingChanges(key)
          // A visit without typing leaves a blank form behind: nothing to restore, nothing to say.
          const blank = pending !== null && !pending.sealed && !pending.unsealed && !hasDraftContent(pending.identity, pending.draft)
          if (pending && (!canWrite || blank)) clearPendingChanges(key)
          if (blank) pending = null
          const opened: OpenedSecrets = pending?.sealed && canWrite ? await openPendingSecrets(key, pending) : { status: "none" }
          if (pending && canWrite && !cancelled) {
            if (opened.status === "later") heldSecretsRef.current = { key, pending }
            applyValues(pending.identity, opened.status === "open" ? applyPendingSecrets(pending.draft, opened.secrets) : pending.draft)
            markPendingBaseline(key, draftForm.getValues())
            reportRestore(pending, unreadableSecrets(pending, opened), t("admin.ex.create.draftRestored"))
            optionsRef.current.onPendingRestored()
            setRestored(true)
          }
          if (!cancelled) setLoadState("ready")
          return
        }
        try {
          const publishedOnly = optionsRef.current.publishedOnly
          let loaded: Exercise
          let loadedVersion: Version
          let viewOnly = false
          if (publishedOnly) {
            loaded = await getExercise(exerciseId)
            viewOnly = publishedOnly(loaded)
            const published = viewOnly && !optionsRef.current.readsDraft?.(loaded)
            if (published && !versionId && !loaded.PublishedVersionID) throw new Error("nothing published")
            loadedVersion = versionId || published
              ? await getVersion(exerciseId, versionId ?? loaded.PublishedVersionID ?? "")
              : await getDraft(exerciseId)
          } else {
            [loaded, loadedVersion] = await Promise.all([
              getExercise(exerciseId),
              versionId ? getVersion(exerciseId, versionId) : getDraft(exerciseId),
            ])
          }
          if (cancelled) return
          if (viewOnly) {
            setReadOnly(true)
            setExercise(loaded)
            setVersion(loadedVersion)
            applyValues(identityOf(loaded, loadedVersion), workingCopyValues(loadedVersion))
            setLoadState("ready")
            return
          }
          const key = !versionId ? pendingBufferKey(knownUserId, exerciseId) : null
          const pending = key ? readPendingChanges(key) : null
          const recovering = readImportReplacement(knownUserId, exerciseId) !== null
          const apply = pending !== null && canWrite && !loaded.ArchivedAt && !recovering
          if (key && pending && !apply) clearPendingChanges(key)
          const opened: OpenedSecrets = key && apply && pending.sealed ? await openPendingSecrets(key, pending) : { status: "none" }
          if (cancelled) return
          if (key && apply && opened.status === "later") heldSecretsRef.current = { key, pending }
          setExercise(loaded)
          setVersion(loadedVersion)
          if (!versionId) { rememberDraftVersion(loadedVersion.ID); revisionRef.current = workingCopyRevision(loadedVersion) }
          savedIdentityRef.current = JSON.stringify(identityOf(loaded, loadedVersion))
          const serverDraft = workingCopyValues(loadedVersion)
          savedDraftRef.current = isStoredVersionId(loadedVersion.ID) ? payloadSignature(toSaveDraftInput(toDraftFormValues(loadedVersion))) : null
          applyValues(apply ? pending.identity : identityOf(loaded, loadedVersion), apply ? mergePendingDraft(serverDraft, pending.draft, opened.status === "open" ? opened.secrets : undefined) : serverDraft)
          if (key && apply) markPendingBaseline(key, draftForm.getValues())
          setLoadState("ready")
          if (apply) {
            reportRestore(pending, unreadableSecrets(pending, opened), t("admin.exPage.toast.pendingRestored"))
            optionsRef.current.onPendingRestored()
            setRestored(true)
          }
        } catch (error) {
          if (cancelled) return
          if (isLoadFailure(error)) { setLoadError(error); setLoadState("error") }
          else setLoadState("notFound")
        }
      } finally {
        finished = true
      }
    }
    void load()
    return () => {
      cancelled = true
      // StrictMode's dev mount→cleanup→mount cancels this run before it ever gets a
      // chance to settle (it's still awaiting the fetch, or — for a synchronous /new
      // pass — hasn't even reached this point yet, since `finished` is set by a
      // synchronous `finally` before any awaited call). Let the next invocation retry
      // from scratch instead of leaving loadStartedRef permanently set and the page
      // stuck on "loading". Once a run HAS settled, later cleanups (real unmount, or a
      // dependency changing again) must NOT re-arm it — only a genuine route change
      // (which remounts this hook via the page's key) should start a new load.
      if (!finished) loadStartedRef.current = false
    }
    // Load once per route (the detail page remounts on id/version change) — see
    // loadStartedRef above for why later userId changes don't re-trigger this.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [exerciseId, versionId, userId, loadAttempt])

  // Sealed values held back because the draft key was not here at the restore (or did not come within ~5 s): once it arrives
  // they fill their fields, matched by client key, as a restore would (the buffered value wins) unless the author changed
  // that field since the restore; the change is buffered again, sealed with the key.
  useEffect(() => {
    if (loadState !== "ready") return
    const fill = () => {
      const held = heldSecretsRef.current
      if (!held || !currentDraftKey()) return
      heldSecretsRef.current = null
      void openPendingSecrets(held.key, held.pending).then((opened) => {
        if (!mountedRef.current) return
        // The key came and cannot open them (signed out since): say so now. What was unkept before was said at the restore.
        if (opened.status === "none") { reportRestore({ ...held.pending, unsealed: [] }, true, null); return }
        if (opened.status !== "open") return
        for (const item of pendingSecretFills(held.key, draftForm.getValues(), opened.secrets)) draftForm.setValue(item.path as never, item.value as never, { shouldDirty: true })
      })
    }
    fill()
    return subscribeDraftKey(fill)
  }, [loadState, draftForm, reportRestore])

  useEffect(() => {
    if (restored) autosave.markChanged()
    // Once per restore; autosave.markChanged is stable (see the watch effect below).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restored])

  useEffect(() => {
    if (!editable || loadState !== "ready") return
    // One check per burst of synchronous changes: a keystroke in a base variant is followed by
    // one mirror write per linked variant (useLinkedVariantSync); the whole-form signature is
    // computed once for all of them, after the burst.
    let scheduled = false
    let active = true
    const check = () => {
      scheduled = false
      if (!active || replacementFence.current) return
      // A new item (an added task, a copied device, an imported variable) gets its client key before anything is buffered.
      const keys = clientKeyFills(draftForm.getValues())
      if (keys.length > 0) {
        suppressRef.current = true
        withLinkedMirrorMuted(draftForm.control, () => { for (const fill of keys) draftForm.setValue(fill.path as never, fill.value as never) })
        suppressRef.current = false
      }
      const next = signature()
      if (next === lastSignatureRef.current) return
      lastSignatureRef.current = next
      autosave.markChanged()
    }
    const onChange = () => {
      if (suppressRef.current || scheduled) return
      scheduled = true
      queueMicrotask(check)
    }
    checkPendingRef.current = () => { if (scheduled) check() }
    // eslint-disable-next-line react-hooks/incompatible-library -- Imperative form subscription; React Compiler must not memoize this effect.
    const identityWatch = identityForm.watch((_values, { name, type }) => {
      // The error of the changed field goes away as soon as its value changes; the rules run again when the field is left.
      if (name && !suppressRef.current && isLeafChange(identityForm.getValues(name), type) && identityForm.getFieldState(name).error) identityForm.clearErrors(name)
      onChange()
    })
    const draftWatch = draftForm.watch((_values, { name, type }) => {
      // A server error beside a field goes away when the author changes that field, without waiting for a blur or a publish check;
      // so does a rule's error of the changed field (the rules run again when it is left or on the next check). Only that
      // field's: an append, a remove or a move of items keeps the errors of the other fields.
      if (!suppressRef.current) {
        settleChangedServerErrors(draftForm)
        if (name && isLeafChange(draftForm.getValues(name as never), type) && draftForm.getFieldState(name).error) draftForm.clearErrors(name)
      }
      onChange()
    })
    // The baseline is the last loaded or acknowledged state (applyValues, a save); it is NOT taken here. An edit made
    // between the commit that shows the form and this passive effect (a keystroke in the first frame) was invisible to
    // the subscription above; comparing against the baseline picks it up instead of adopting it as «already saved».
    check()
    return () => {
      // A change still waiting for its check is not dropped by a re-subscription.
      if (scheduled) check()
      active = false
      checkPendingRef.current = () => undefined
      identityWatch.unsubscribe()
      draftWatch.unsubscribe()
    }
    // autosave.markChanged is a useCallback with a fixed dependency chain (stable across
    // renders) even though the `autosave` object it hangs off is re-memoized on every
    // status change; depending on the whole object would resubscribe watch on every
    // "pending"/"saving"/"saved" transition for no behavioral benefit.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editable, loadState, identityForm, draftForm, signature, autosave.markChanged])

  // On unmount, layout cleanups run before every passive one, so an edit still waiting for its
  // check is marked before the autosave hook's unmount flush looks for unsaved changes.
  useLayoutEffect(() => () => checkPendingRef.current(), [])

  const hasLocalDraft = useCallback(() => {
    checkPendingRef.current()
    if (exerciseIdRef.current) return false
    const identity = identityForm.getValues()
    return !identitySchema.shape.Name.safeParse(identity.Name).success && hasDraftContent(identity, draftForm.getValues())
  }, [identityForm, draftForm])

  const reloadLoses = useCallback(() => {
    checkPendingRef.current()
    if (!autosave.hasUnsaved()) return false
    const draft = draftForm.getValues()
    // A form changed and put back to blank holds nothing to lose.
    if (!exerciseIdRef.current && !hasDraftContent(identityForm.getValues(), draft) && secretsSignature(draft) === secretsSignature(emptyDraft())) return false
    const stored = autosave.settleBuffer()
    const key = bufferKey()
    return !stored || !key || pendingWriteLosesSecrets(key)
  }, [autosave, identityForm, draftForm, bufferKey])

  const reloadWorkingCopy = useCallback(async () => {
    const id = exerciseIdRef.current
    if (!id) return
    const [loaded, draft] = await Promise.all([getExercise(id), getDraft(id)])
    setExercise(loaded)
    setVersion(draft)
    rememberDraftVersion(draft.ID)
    revisionRef.current = workingCopyRevision(draft)
    savedIdentityRef.current = JSON.stringify(identityOf(loaded, draft))
    savedDraftRef.current = isStoredVersionId(draft.ID) ? payloadSignature(toSaveDraftInput(toDraftFormValues(draft))) : null
    applyValues(identityOf(loaded, draft), workingCopyValues(draft))
  }, [applyValues, rememberDraftVersion, setExercise])

  const reloadAfterConflict = useCallback(async () => {
    const id = exerciseIdRef.current
    if (!id) return
    // A failed reload leaves the conflict, the queue and the exact edits in place.
    const [loaded, draft] = await Promise.all([getExercise(id), getDraft(id)])
    await autosave.discard()
    authorityRevisionRef.current += 1
    setExercise(loaded); setVersion(draft); rememberDraftVersion(draft.ID)
    revisionRef.current = workingCopyRevision(draft)
    savedIdentityRef.current = JSON.stringify(identityOf(loaded, draft))
    savedDraftRef.current = isStoredVersionId(draft.ID) ? payloadSignature(toSaveDraftInput(toDraftFormValues(draft))) : null
    applyValues(identityOf(loaded, draft), workingCopyValues(draft))
    lastSaveErrorRef.current = null
    conflictRef.current = null
    setConflict(null)
  }, [autosave, setExercise, rememberDraftVersion, applyValues])

  const prepareImportReplacement = useCallback(async () => {
    checkPendingRef.current()
    replacementFence.current = true
    setReplacementActive(true)
    const ok = await autosave.prepareReplacement()
    if (!ok) { replacementFence.current = false; setReplacementActive(false) }
    return ok
  }, [autosave])
  const cancelImportReplacement = useCallback(() => {
    const id = exerciseIdRef.current
    if (userId && id) clearImportReplacement(userId, id)
    replacementFence.current = false
    autosave.resumeReplacement()
    setReplacementActive(false)
    setReplacementRecovery(null)
  }, [autosave, userId])
  const recordImportDispatch = useCallback((input: ArchiveCommitInput, jobID?: string) => {
    const id = exerciseIdRef.current
    if (!userId || !id) return
    const existing = readImportReplacement(userId, id)
    const marker = existing && sameImportPlan(existing, input) ? existing : replacementMarker(userId, id, input)
    const next: ImportReplacementMarker = { ...marker, ...(jobID ? { jobID, state: "running" as const } : {}) }
    writeImportReplacement(next)
    setReplacementRecovery(next)
  }, [userId])
  const reconcileImportReplacement = useCallback(async () => {
    replacementFence.current = true
    setReplacementActive(true)
    // An authoritative reload failure must leave the fence and exact old form values in place.
    const id = exerciseIdRef.current
    if (!id) return
    const [loaded, draft] = await Promise.all([getExercise(id), getDraft(id)])
    await autosave.discard()
    authorityRevisionRef.current += 1
    setExercise(loaded); setVersion(draft); rememberDraftVersion(draft.ID)
    revisionRef.current = workingCopyRevision(draft)
    savedIdentityRef.current = JSON.stringify(identityOf(loaded, draft))
    savedDraftRef.current = isStoredVersionId(draft.ID) ? payloadSignature(toSaveDraftInput(toDraftFormValues(draft))) : null
    applyValues(identityOf(loaded, draft), workingCopyValues(draft))
    if (userId) clearImportReplacement(userId, id)
    replacementFence.current = false
    autosave.resumeReplacement()
    setReplacementActive(false); setReplacementRecovery(null)
  }, [autosave, userId, setExercise, rememberDraftVersion, applyValues])

  const replacementMethods = useRef({ prepare: prepareImportReplacement, cancel: cancelImportReplacement })
  useLayoutEffect(() => { replacementMethods.current = { prepare: prepareImportReplacement, cancel: cancelImportReplacement } })
  useEffect(() => {
    if (!userId || !exerciseId) return
    const unregister = registerImportEditor(userId, exerciseId, { prepare: () => replacementMethods.current.prepare(), cancel: () => replacementMethods.current.cancel() })
    return () => {
      // Retain an orphan only while its old PATCH/PUT drain is unresolved. A later catalog
      // import awaits it before obtaining the target's final revision preview.
      if (autosave.hasUnsaved()) void autosave.prepareReplacement?.().finally(unregister)
      else unregister()
    }
    // Queue methods are stable; the ref supplies current editor callbacks without re-registering on save status.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId, exerciseId, autosave.hasUnsaved, autosave.prepareReplacement])

  useEffect(() => {
    if (!userId || !exerciseId) return
    const update = () => {
      const marker = readImportReplacement(userId, exerciseId)
      if (!marker) return
      replacementFence.current = true
      setReplacementActive(true)
      setReplacementRecovery(marker)
    }
    window.addEventListener("exercises:import-replacement", update)
    window.addEventListener("storage", update)
    return () => { window.removeEventListener("exercises:import-replacement", update); window.removeEventListener("storage", update) }
  }, [userId, exerciseId])

  const retryLoad = useCallback(() => {
    loadStartedRef.current = false
    setLoadError(null)
    setLoadState("loading")
    setLoadAttempt((attempt) => attempt + 1)
  }, [])

  const setElevation = useCallback((elevation: Version["Elevation"]) => setVersion((current) => current && { ...current, Elevation: elevation }), [])

  const getDraftVersionId = useCallback(() => draftVersionIdRef.current, [])

  // An edit made in the same tick as a flush (or an unsaved check) is counted before it.
  const editorAutosave = useMemo<ExerciseAutosave>(() => ({
    ...autosave,
    flush: () => { checkPendingRef.current(); return autosave.flush() },
    hasUnsaved: () => { checkPendingRef.current(); return autosave.hasUnsaved() },
  }), [autosave])

  return {
    replacementActive, replacementRecovery, prepareImportReplacement, cancelImportReplacement, recordImportDispatch, reconcileImportReplacement,
    loadState, loadError, retryLoad, exercise, setExercise, version, identityForm, draftForm, autosave: editorAutosave, saveErrorIssues: () => placedIssuesRef.current, getDraftVersionId, reloadWorkingCopy, readOnly, setElevation, hasLocalDraft, reloadLoses, settleForReload: flushPendingSealing,
    conflict, reloadAfterConflict,
  }
}
