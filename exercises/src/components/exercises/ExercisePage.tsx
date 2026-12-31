"use client"

import { useBrainUse } from "@/lib/useBrainUse"
import { useT } from "@/i18n/useT"
import { appPath } from "@/lib/language"
import { useCallback, useEffect, useRef, useState } from "react"
import { useWatch } from "react-hook-form"
import { identitySchema } from "@/lib/exerciseSchemas"
import { useRouter } from "next/navigation"
import { getExerciseCapabilities, type ExerciseCapabilities } from "@/api/exercises/capabilities"
import type { Exercise } from "@/api/exercises/catalog"
import { getTestRunLengths, listDeploys, type DeployListItem } from "@/api/exercises/deploy"
import { getVersion, type DeviceOutside, type Version } from "@/api/exercises/versions"
import { ErrorPage } from "@/components/ErrorPage"
import { Button } from "@/components/ui/button"
import { useImportJob } from "@/lib/importJobs"
import { importStageText } from "@/lib/importStage"
import { Spinner } from "@/components/ui/spinner"
import { ImportDialog } from "./ImportDialog"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { testVariantOptions } from "@/lib/testVariantOptions"
import { useActiveDeploys } from "@/lib/useActiveDeploys"
import { LabCapabilitiesProvider } from "@/components/exercises/editor/labCapabilities"
import { ConsoleCablesAvailableProvider, KernelLogAvailableProvider } from "@/components/exercises/editor/consoleLines"
import { setConsoleLimits } from "@/lib/editor/consolePorts"
import { GatewayLimitProvider } from "@/components/exercises/editor/gatewayLimit"
import { EditorProvider, type EditorApi } from "@/components/exercises/editor/context"
import { EditorHeader } from "@/components/exercises/editor/EditorHeader"
import { EditorShell } from "@/components/exercises/editor/EditorShell"
import { useSolveCheck } from "@/lib/useSolveCheck"
import { solveActive } from "@/api/exercises/solveCheck"
import { SolveCheckCard } from "./solveCheck/SolveCheckCard"
import { SolveStartDialog } from "./solveCheck/SolveStart"
import { TestStartDialog } from "@/components/exercises/editor/slots"
import { cancelBooking, getRoom, type Booking } from "@/api/exercises/testLabs"
import { runMinutes } from "@/components/exercises/editor/test/TestStartDialog"
import type { NormalizedVariant } from "@/api/exercises/versions"
import { useTestBookings } from "./useTestBookings"
import { variantBookingSize } from "@/lib/noTestLabRoom"
import { DevicePersistenceProvider } from "@/components/exercises/DevicePersistenceContext"
import { ExerciseIdProvider } from "@/components/exercises/ExerciseIdContext"
import { ImageUploadsProvider } from "@/components/exercises/ImageUploads"
import { EditorPositionProvider, useEditorValidationFocus } from "@/components/exercises/EditorPosition"
import { ArchivedBanner, DraftConflictBanner, VersionBanner } from "@/components/exercises/ExerciseBanners"
import { type HeaderBadge, type HeaderMode, type TestVariantOption } from "@/components/exercises/ExerciseHeader"
import { TopologyResourcesButton } from "@/components/exercises/TopologyResourcesPanel"
import { ResourcesConfigLoadingProvider, ResourcesConfigProvider } from "@/components/exercises/ResourcesConfigContext"
import type { LabCapabilities, ResourcesConfig } from "@/api/exercises/capabilities"
import { RunningLabsDialog } from "@/components/exercises/RunningLabsDialog"
import { ExportDialog } from "@/components/exercises/ExportDialog"
import { HistoryDialog } from "@/components/exercises/HistoryDialog"
import type { ExercisePermissions } from "@/api/exercises/catalog"
import { needSecondFactor } from "@/lib/secondFactorNeeded"
import { ModuleReadsContext } from "@/components/exercises/ModuleReadsContext"
import { SnapshotDialog } from "@/components/exercises/SnapshotDialog"
import { useExerciseActions } from "@/components/exercises/useExerciseActions"
import { useExerciseEditor } from "@/components/exercises/useExerciseEditor"
import "@/styles/exercise-general.css"
import "@/styles/editor-shell.css"
import { Form } from "@/components/ui/form"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { DEFAULT_EDITOR_POSITION, editorPositionStorageKey, parseEditorPosition, type EditorPosition } from "@/lib/editorPosition"
import { positionForDraftIssue } from "@/lib/exerciseErrorNavigation"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref, testLabHref, testLabStartHref, walkthroughHref } from "@/lib/exerciseRoutes"
import { canPublishExercise, exerciseBadgeKind, formatExerciseDate, formatExerciseDateTime } from "@/lib/exerciseStatus"
import { useExerciseLeaveGuard } from "@/lib/useExerciseLeaveGuard"
import { useReloadGuard } from "@/lib/useReloadGuard"
import { useRole } from "@/lib/useRole"
import { useExerciseAccess } from "@/components/shell/AccessContext"
import { getExercise } from "@/api/exercises/catalog"
import { FileDownloadsContext } from "./AttachmentDownload"
import { ApiError } from "@/api/client"
import { toastApiError } from "@/components/ui/toastApiError"
import { headerStatus } from "@/lib/catalogList"
import { useReturnContext } from "@/components/shell/ReturnContext"
import { canDuplicate, defaultOwner, editorPermissions, infrastructureAllowed, isReadOnlyCatalogView, ownerOptions } from "@/lib/exerciseRights"
import { SelectMenu } from "@ui/controls/select-menu"
import { ModuleAccessDialog } from "./ModuleAccessDialog"
import { AccessCard, EventAccessCard } from "./AccessCard"
import { EventReturnCallout, InfrastructureBlockedNote, ReadOnlyBanner } from "./EventBanners"
import { DuplicateDialog } from "./DuplicateDialog"
import { OpenToCell, openToMarks, SuitabilityBadge } from "./catalog/CatalogCells"
import { NoAccessScreen } from "@/components/shell/NoAccessScreen"
import { functionalAllowed } from "@/lib/consent"

// eventId: owner event of a new exercise (from /new?event=…), used from Phase 2 on.
type Props = { exerciseId: string | null; versionId: string | null; eventId?: string | null; /** The variant a refused test start came back with: the start dialog opens on it. */ testVariant?: string | null }
type DialogName = "history" | "snapshot" | "revert" | "restore" | "archive" | "delete" | "export" | "access" | "duplicate" | "import" | "test" | "reload" | "solve"

/** A backend that does not say who reads the working copy leaves it to who edits it. */
const mayViewDraft = ({ Permissions }: { Permissions?: ExercisePermissions | null }) => Permissions?.CanViewDraft ?? Permissions?.CanEdit ?? false

export function ExercisePage(props: Props) {
  const t = useT()
  const { isLoading } = useRole()
  if (isLoading) return <LoadingArea className="h-full" label={t("admin.loading")} />
  return <ExerciseScreen {...props} />
}

function ExerciseScreen({ exerciseId, versionId, eventId = null, testVariant = null }: Props) {
  const t = useT()
  const { can, me } = useRole()
  const { access } = useExerciseAccess()
  const { returnUrl } = useReturnContext()
  // Owner of a NEW exercise: "" = catalog, an event ID, or null = must be picked first.
  const [owner, setOwner] = useState<string | null>(() => access ? defaultOwner(access, eventId) : "")
  const [ownerTouched, setOwnerTouched] = useState(false)
  // ?event= resolves after mount (return context): adopt it until the user picks an owner.
  // The rights may be read after the event is known: the default is taken once both are here.
  const [ownerFor, setOwnerFor] = useState<string | null | undefined>(access ? eventId : undefined)
  if (access && eventId !== ownerFor) {
    setOwnerFor(eventId)
    if (!ownerTouched) setOwner(defaultOwner(access, eventId))
  }
  const [loadedExercise, setLoadedExercise] = useState<Exercise | null>(null)
  const rights = editorPermissions(loadedExercise, access, can)
  const permissions = { write: rights.write, publish: rights.publish, delete: rights.delete, export: rights.export, archive: rights.archive }
  const [justDone, setJustDone] = useState<"created" | "published" | null>(null)
  const isVersion = versionId !== null
  const userId = me?.ID ?? null
  const [mode, setMode] = useState<"view" | "edit">(() => exerciseId && new URLSearchParams(window.location.search).get("edit") !== "1" ? "view" : "edit")
  const [dialog, setDialog] = useState<DialogName | null>(null)
  // Bumped when the access dialog closes: the card reads the list again.
  const [accessVersion, setAccessVersion] = useState(0)
  const router = useRouter()
  // The user's running test labs, offered instead of a start once the limit of running labs is reached.
  const [limitReached, setLimitReached] = useState<{ items: DeployListItem[]; at: number } | null>(null)
  const [maxTests, setMaxTests] = useState(1)
  const activeDeploys = useActiveDeploys(exerciseId)
  // A lab whose lease is over only waits to be ended: it is not "the running test" of the exercise.
  const activeDeploy = activeDeploys.items.find((item) => !item.Expired) ?? null
  const [laboratories, setLaboratories] = useState<boolean | null>(null)
  const [devicePersistence, setDevicePersistence] = useState(false)
  const [resourcesConfig, setResourcesConfig] = useState<ResourcesConfig | null>(null)
  const [labCapabilities, setLabCapabilities] = useState<LabCapabilities | null>(null)
  const [maxGateways, setMaxGateways] = useState<number | null>(null)
  const [consoleCables, setConsoleCables] = useState<boolean | null>(null)
  const [kernelLog, setKernelLog] = useState<boolean | null>(null)
  const [capabilitiesDone, setCapabilitiesDone] = useState(false)
  const [publishedVersions, setPublishedVersions] = useState<Partial<Record<string, Version>>>({})
  const [position, setPosition] = useState<EditorPosition>(DEFAULT_EDITOR_POSITION)
  const [leaveOffline, setLeaveOffline] = useState(false)
  // Reloading the working copy after someone else changed it: the confirmation's busy state and inline error.
  const [reloading, setReloading] = useState(false)
  const [reloadError, setReloadError] = useState("")
  const { formRef, focusField } = useEditorValidationFocus()
  // The editor's api for what lives above its provider (the publish check opens the issues list).
  const editorApi = useRef<EditorApi | null>(null)
  // “Enter the name” under the image field: the General tab, with the cursor in the name.
  const showNameField = () => {
    updatePosition("tab", "general")
    window.setTimeout(() => document.getElementById("exercise-name")?.focus(), 0)
  }

  const editor = useExerciseEditor({
    exerciseId,
    versionId,
    editable: !isVersion && mode === "edit" && permissions.write && (exerciseId !== null || owner !== null),
    canWrite: permissions.write,
    userId,
    ownerEventId: owner || null,
    publishedOnly: access && !access.IsAdmin ? (loaded) => isReadOnlyCatalogView(access, loaded) : undefined,
    readsDraft: mayViewDraft,
    onCreated: (createdExercise) => {
      // Not router.replace: /new → /detail is another route segment and would remount the editor.
      window.history.replaceState(null, "", appPath(exerciseHref(createdExercise.ID)))
      toast.success(t("admin.exPage.toast.created"))
      setJustDone("created")
    },
    onPendingRestored: () => setMode("edit"),
  })
  const selectedName = useWatch({ control: editor.identityForm.control, name: "Name" })
  const exercise = editor.exercise
  // Rights follow the loaded card (server Permissions); synced from the editor state.
  if (exercise !== loadedExercise) setLoadedExercise(exercise)
  const readOnly = editor.readOnly
  // Read-only, and what is on screen is the working copy rather than the published version.
  const showsDraft = readOnly && !isVersion && editor.exercise !== null && mayViewDraft(editor.exercise)
  const ownerEventId = exercise ? exercise.OwnerEventID : owner || null
  const infraAllowed = infrastructureAllowed(access, ownerEventId)
  const publishedIdRef = useRef<string | null | undefined>(undefined)
  const archived = Boolean(exercise?.ArchivedAt)
  const brain = useBrainUse()
  // Cyber Brain asks the platform for the source by the version: the working copy, else the published one.
  const sourceVersion = exercise?.DraftVersionID ?? exercise?.PublishedVersionID ?? null
  // The check by solving is for who may edit the module: its steps show a solution.
  const solve = useSolveCheck(exercise && permissions.write && !isVersion && !readOnly ? exercise.ID : null)
  const editing = !editor.replacementActive && !isVersion && !archived && mode === "edit" && permissions.write && !readOnly && (exercise !== null || owner !== null)
  const replacementJob = useImportJob(editor.replacementRecovery?.jobID ?? null)
  const [replacementError, setReplacementError] = useState<string | null>(null)
  const reconciling = useRef(false)
  useEffect(() => {
    if (!editor.replacementRecovery || editor.loadState !== "ready" || dialog === "import" || reconciling.current || replacementError) return
    if (replacementJob?.state === "failed") { editor.cancelImportReplacement(); return }
    if (replacementJob?.state !== "done" && editor.replacementRecovery.state !== "done") return
    reconciling.current = true
    void editor.reconcileImportReplacement().catch(() => setReplacementError("admin.exImport.update.reconcileError")).finally(() => { reconciling.current = false })
  }, [replacementJob, editor, dialog, replacementError])
  const saveStatus = editor.autosave.status
  // A new task without a name is not on the server: only this browser holds it.
  // What the person holds on the module changed: read it again, or leave when it is not theirs to open any more.
  async function refreshExercise(id: string) {
    try {
      editor.setExercise(await getExercise(id))
    } catch (error) {
      if (!(error instanceof ApiError && (error.status === 403 || error.status === 404))) { toastApiError(error); return }
      leave.allowNavigation()
      router.replace("/")
    }
  }
  const leave = useExerciseLeaveGuard(
    () => editing && (exercise !== null ? (saveStatus === "pending" || saveStatus === "saving" || saveStatus === "error") : editor.hasLocalDraft()),
  )
  // Reload and tab close: asked only when the browser does not keep what is unsaved.
  const reloadGuard = useReloadGuard({ loses: () => !leave.bypassed() && editor.reloadLoses(), settle: editor.settleForReload })
  // A leave request on an unsaved new task: nothing to send, ask and keep the draft in this browser.
  const [cancelNewAsk, setCancelNewAsk] = useState(false)
  const leaveDraft = leave.destination !== null && exercise === null
  const actions = useExerciseActions({
    editor, canWrite: permissions.write, canDelete: permissions.delete && rights.viewUsage, setMode, setPosition, focusField,
    allowNavigation: leave.allowNavigation,
    onIssues: (issues) => editorApi.current?.showIssues(issues, "publish"),
  })
  // “Go to”: the tab, variant and sub-view that hold the field at a form path, then the field itself.
  const goToField = useCallback((path: PropertyKey[]) => {
    if (permissions.write) setMode("edit")
    setPosition((current) => positionForDraftIssue(current, editor.draftForm.getValues(), path))
    // A placeholder is a chip in the text, not a control: the error sits under the description, which takes the focus.
    focusField(path[2] === "Tasks" && path[4] === "Placeholders" ? path.slice(0, 4).concat("Description") : path)
  }, [permissions.write, editor.draftForm, focusField])

  const positionKey = userId && exercise ? editorPositionStorageKey(userId, exercise.ID) : null
  useEffect(() => {
    if (!positionKey) return
    let stored: EditorPosition | null = null
    try { stored = parseEditorPosition(window.localStorage.getItem(positionKey)) } catch { /* storage unavailable */ }
    // Syncing from external storage once the key is known (the exercise loads async).
    // The address may name the variant (?variant=2): it wins over where the editor was left.
    const asked = Number(new URLSearchParams(window.location.search).get("variant"))
    if (asked > 0) stored = { ...(stored ?? DEFAULT_EDITOR_POSITION), variant: asked - 1 }
    // eslint-disable-next-line react-hooks/set-state-in-effect -- external storage, read once the key is known
    if (stored) setPosition(stored)
  }, [positionKey])

  function updatePosition<K extends keyof EditorPosition>(key: K, value: EditorPosition[K]) {
    if (key === "variant") {
      const address = new URL(window.location.href)
      if (value) address.searchParams.set("variant", String(Number(value) + 1))
      else address.searchParams.delete("variant")
      window.history.replaceState(window.history.state, "", address)
    }
    setPosition((current) => {
      const next = { ...current, [key]: value }
      if (positionKey) {
        try { if (functionalAllowed()) window.localStorage.setItem(positionKey, JSON.stringify(next)) } catch { /* best effort */ }
      }
      return next
    })
  }

  // Virtual machines switched off on the platform: their sizes stay (a device that holds one shows it), no new one is offered.
  const resourcesOf = ({ Resources, LabCapabilities: lab }: ExerciseCapabilities) => Resources?.VM && lab?.PlatformProfiles?.vm !== true ? { ...Resources, VM: { ...Resources.VM, Offered: false } } : Resources ?? null

  useEffect(() => {
    if (!permissions.write || isVersion) return
    let cancelled = false
    getExerciseCapabilities()
      .then((capabilities) => { if (!cancelled) { setLaboratories(capabilities.Laboratories); setMaxTests(Math.max(1, capabilities.MaxActiveTestDeploys ?? 1)); setDevicePersistence(capabilities.DevicePersistence ?? false); setResourcesConfig(resourcesOf(capabilities)); setMaxGateways(capabilities.MaxLabGateways ?? null); setLabCapabilities(capabilities.LabCapabilities ?? null); setConsoleCables(capabilities.ConsoleCablesAvailable ?? null); setKernelLog(capabilities.KernelLogAvailable ?? null); setConsoleLimits(capabilities.Resources); setCapabilitiesDone(true) } })
      .catch(() => { if (!cancelled) { setLaboratories(false); setCapabilitiesDone(true) } })
    return () => { cancelled = true }
  }, [permissions.write, isVersion])

  const currentId = exercise?.ID ?? null
  const publishedVersionId = exercise?.PublishedVersionID ?? null
  useEffect(() => {
    if (!currentId) return
    const previous = publishedIdRef.current
    publishedIdRef.current = publishedVersionId
    // eslint-disable-next-line react-hooks/set-state-in-effect -- reacting to a server-side publish
    if (previous !== undefined && publishedVersionId && previous !== publishedVersionId) setJustDone("published")
  }, [currentId, publishedVersionId])
  const publishedKey = currentId && publishedVersionId ? JSON.stringify([currentId, publishedVersionId]) : null
  // A card's properties are actor-visible (often draft-derived). Only the actual
  // publication may supply these facts. Reuse an already loaded matching snapshot.
  const loadedPublication = !isVersion && editor.version && editor.version.ExerciseID === currentId && editor.version.ID === publishedVersionId ? editor.version : null
  const cachedPublication = publishedKey ? publishedVersions[publishedKey] : undefined
  const publishedVersion = !isVersion ? loadedPublication ?? cachedPublication ?? null : null
  useEffect(() => {
    if (!currentId || !publishedVersionId || !publishedKey || isVersion) return
    const exerciseId = currentId
    const versionId = publishedVersionId
    const cacheKey = publishedKey
    let cancelled = false
    async function loadPublication() {
      const snapshot = await Promise.resolve(loadedPublication ?? cachedPublication ?? getVersion(exerciseId, versionId))
      if (cancelled || !snapshot || snapshot.ExerciseID !== exerciseId || snapshot.ID !== versionId) return
      setPublishedVersions((current) => current[cacheKey] === snapshot ? current : { ...current, [cacheKey]: snapshot })
    }
    void loadPublication().catch(() => undefined)
    return () => { cancelled = true }
  }, [currentId, publishedVersionId, publishedKey, isVersion, loadedPublication, cachedPublication])
  // History belongs entirely to the selected snapshot. A checkpoint never inherits
  // the current publication date; pending/failed lookups remain unknown, not unpublished.
  const publishedAt = isVersion ? editor.version?.PublishedAt ?? null : publishedVersion?.PublishedAt ?? null

  useEffect(() => {
    if (!leave.destination) return
    if (editor.exercise === null) return
    let cancelled = false
    void editor.autosave.flush().then((ok) => {
      if (cancelled) return
      if (ok) leave.finishLeave()
      else setLeaveOffline(true)
    })
    return () => { cancelled = true }
    // React to a new leave request only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leave.destination])

  const resourceBlocked = Boolean(editor.version?.Resources?.Outside.some((issue) => !issue.Covered))
  // The elevation dialog picks a larger block per device: it is written to that device of the working copy.
  const pickDeviceBlock = useCallback((issue: DeviceOutside, presetId: string) => {
    const variants = editor.draftForm.getValues("Variants")
    const variantIndex = variants.findIndex((variant) => variant.ID === issue.VariantID)
    const deviceIndex = variantIndex < 0 ? -1 : variants[variantIndex].Topology.Devices.findIndex((device) => device.ID === issue.DeviceID)
    if (deviceIndex >= 0) editor.draftForm.setValue(`Variants.${variantIndex}.Topology.Devices.${deviceIndex}.ResourcePreset`, presetId, { shouldDirty: true })
  }, [editor.draftForm])
  // A static variant is testable without laboratories; only lab variants depend on the platform.
  const getTestVariants = useCallback((): TestVariantOption[] =>
    testVariantOptions(editor.draftForm.getValues("Variants"), { laboratories, infraAllowed, profiles: labCapabilities?.Profiles }, (n) => t("admin.exDraft.variantN", { n })),
  [editor.draftForm, laboratories, infraAllowed, labCapabilities, t])

  // The testing page: an active lab is reopened, otherwise the page starts one for the chosen variant.
  const openTest = (deployId: string | undefined = activeDeploy?.DeployID, forExercise: string | null = exerciseId) => {
    if (!forExercise || !deployId) return
    leave.allowNavigation()
    router.push(testLabHref(forExercise, deployId))
  }


  const testBookings = useTestBookings(rights.test && Boolean(exerciseId))
  const [dropping, setDropping] = useState<Booking | null>(null)
  const [dropBusy, setDropBusy] = useState(false)
  const [dropError, setDropError] = useState("")
  async function dropBooking() {
    if (!dropping) return
    setDropBusy(true)
    setDropError("")
    try {
      await cancelBooking(dropping.ID)
      setDropping(null)
      toast.success(t("exercises.answers.bookingCancelled"))
      await testBookings.reload()
    } catch (cause) {
      setDropError(exerciseErrorMessage(cause))
    } finally {
      setDropBusy(false)
    }
  }
  // A static variant takes no room.
  const versionResources = editor.version?.Resources ?? null
  const testSize = useCallback((index: number) => {
    const variant = editor.draftForm.getValues("Variants")[index] as unknown as NormalizedVariant | undefined
    return variant?.Topology.Devices.length ? (config: ResourcesConfig) => variantBookingSize(variant, versionResources, config) : null
  }, [editor.draftForm, versionResources])

  // A module without a laboratory asks nothing; an answer that cannot be read leaves the decision to the start.
  const hasRoom = async (index: number): Promise<boolean> => {
    const count = testSize(index)
    if (!count) return true
    try {
      const [caps, lengths] = await Promise.all([getExerciseCapabilities(), getTestRunLengths().catch(() => null)])
      const target = count(caps.Resources)
      return (await getRoom(target.size, target.largestDevice, runMinutes(editor.draftForm.getValues("ExpectedMinutes") ?? 0, lengths))).Available
    } catch {
      return true
    }
  }
  /** The variant the start dialog opens on, when a refused start brought it up. */
  const [testFor, setTestFor] = useState<number | null>(null)

  // The testing page sends a refused start back here: the dialog opens on that variant and tells what can be done.
  const [refused, setRefused] = useState(testVariant ?? null)
  if (refused && editor.loadState === "ready" && capabilitiesDone && rights.test) {
    setRefused(null)
    setTestFor(Math.max(0, editor.draftForm.getValues("Variants").findIndex((variant) => variant.ID === refused)))
    setDialog("test")
  }
  useEffect(() => {
    if (!testVariant) return
    const address = new URL(window.location.href)
    address.searchParams.delete("test")
    window.history.replaceState(window.history.state, "", address)
  }, [testVariant])

  // The test lab: the draft is saved and checked first, then the page starts the lab for the chosen variant.
  const [starting, setStarting] = useState(false)
  const startTest = (index: number) => {
    setDialog(null)
    setTestFor(null)
    setStarting(true)
    void actions.test(index).then(async (target) => {
      if (!target) return
      // A user runs a limited number of test labs across all exercises: open the running
      // one (this exercise's, or pick among them) instead of failing.
      const running = await listDeploys().catch(() => [] as DeployListItem[])
      const here = running.find((item) => item.ExerciseID === target.exerciseId)
      if (here) { openTest(here.DeployID); return }
      if (running.filter((item) => !item.Expired).length >= maxTests) { setLimitReached({ items: running, at: Date.now() }); return }
      // No room is told here, with the way to book it: the testing page is not opened to fail.
      if (!await hasRoom(index)) { setTestFor(index); setDialog("test"); return }
      leave.allowNavigation()
      router.push(testLabStartHref(target.exerciseId, target.versionId, target.variantId))
    }).finally(() => setStarting(false))
  }
  // One variant leaves nothing to ask; the dialog is for several, and for one that cannot start (it says why).
  const onTest = () => {
    const variants = getTestVariants()
    if (variants.length === 1 && !variants[0].disabled) startTest(variants[0].index)
    else setDialog("test")
  }

  // The check takes what is saved, of the variant that is open; what is wrong with the draft is told by its own words.
  const startSolve = async (): Promise<boolean> => {
    const target = await actions.test(position.variant)
    if (!target) return false
    await solve.start({ versionId: target.versionId, variantId: target.variantId })
    return true
  }
  const solveVariant = editor.version?.Variants[position.variant] ?? editor.version?.Variants[0]
  const solveBlocked = solveVariant && solveVariant.Topology.Devices.length > 0 && !solveVariant.Topology.Devices.some((device) => device.Type === "vpn_gateway") && !solveVariant.Tasks.some((task) => (task.Attachments?.length ?? 0) > 0)

  const owners = access ? ownerOptions(access, t("exercises.owner.catalog")) : []
  if (!exerciseId && !permissions.write) {
    return <NoAccessScreen mode="block" title={t("admin.ex.create.forbidden")} />
  }
  if (editor.loadState === "loading") return <LoadingArea className="h-full" label={t("admin.loading")} />
  if (editor.loadState === "notFound") return <ErrorPage mode="block" status={404} title={t("admin.exDetail.notFound")} />
  if (editor.loadState === "error") return <ErrorPage mode="block" status={500} title={t("admin.exDetail.loadError")} error={editor.loadError} onRetry={editor.retryLoad} />

  const headerMode: HeaderMode = readOnly ? "readonly" : isVersion ? "version" : exercise === null ? "new" : mode
  // The internal notes are for full access only (admins, the owner event's owners/managers); the API blanks them
  // for other readers, so the fields are left out instead of showing empty.
  const showNotes = Boolean(access?.IsAdmin) || permissions.write
  // The author gives access; full access sees the list and names an author for a module left without one.
  // Held but asleep until the person adds a second factor: the control stays and says so.
  const waits = (name: string) => exercise?.Permissions?.Inactive?.includes(name) ?? false
  const deleteWaits = waits("CanDelete")
  const accessWaits = waits("CanManageAccess")
  // What the server lets this person do with the access of the module; nothing is worked out here.
  const granted = exercise?.Permissions
  const catalogAccess = Boolean(exercise && exercise.Scope === "catalog" && !isVersion)
  const viewsAccess = catalogAccess && Boolean(granted?.CanViewAccess || accessWaits)
  const manages = catalogAccess && Boolean(granted?.CanManageAccess)
  const version = editor.version
  // One selected-version context; published-only readers never see working-copy state.
  const unpublishedWork = Boolean(exercise?.HasChanges || (editing && (saveStatus === "pending" || saveStatus === "saving" || saveStatus === "error")))
  const badge: HeaderBadge | null = isVersion && version
    ? { kind: "version", label: t("admin.exPage.badge.version", { date: formatExerciseDate(version.PublishedAt ?? version.CreatedAt) }) }
    : exercise ? { kind: exerciseBadgeKind({ ...exercise, HasChanges: (!readOnly || showsDraft) && unpublishedWork }) } : null

  const resourcesButton = infraAllowed ? <TopologyResourcesButton form={editor.draftForm} exerciseId={exercise?.ID ?? null} resources={editor.version?.Resources ?? null} elevation={editor.version?.Elevation ?? null}
    config={resourcesConfig} canRequest={editing && rights.requestResources} canPublish={permissions.publish}
    flush={() => editor.autosave.flush()} onRequested={editor.setElevation} onPickBlock={pickDeviceBlock}
    isVm={(issue) => editor.draftForm.getValues("Variants").some((variant) => variant.Topology.Devices.some((device) => device.ID === issue.DeviceID && device.Profile === "vm"))} /> : undefined
  // Where a new module will live: a choice only when there is one; it stands with the facts, not above the page.
  // Where it is stored follows from the rights and the event the person came from; asked only when neither tells.
  const ownerField = !exercise && access && defaultOwner(access, eventId) === null ? <section className="general-section" aria-labelledby="owner-label">
    <h2 id="owner-label" className="general-section-title">{t("exercises.create.owner")}</h2>
    <SelectMenu value={owner ?? "__none"} onChange={(value) => { setOwnerTouched(true); setOwner(value === "__none" ? null : value) }} ariaLabel={t("exercises.create.owner")}
      options={[...(owner === null ? [{ value: "__none", label: t("exercises.owner.pick") }] : []), ...owners.map((option) => ({ value: option.value, label: option.label }))]}
      className="w-full min-w-0 text-sm" />
    {owner === null && <p className="text-xs text-muted-foreground">{t("exercises.owner.required")}</p>}
  </section> : null
  const saveBlockedReason = exercise ? undefined : owner === null ? t("exercises.owner.required") : identitySchema.shape.Name.safeParse(selectedName).success ? undefined : t("admin.exPage.save.needName")
  // «Доступ» on «General»: for who may give it (a catalog module); a new one only says when it is set.
  const accessCard = exercise
    ? exercise.Scope === "event" && !isVersion ? <EventAccessCard />
      : viewsAccess && <AccessCard moduleId={exercise.ID} author={exercise.AuthorName} version={accessVersion} locked={accessWaits}
        manage={manages || accessWaits} nameAuthor={Boolean(granted?.CanNameAuthor)} sharing={Boolean(granted?.CanShareAccess || accessWaits)} openToAll={Boolean(exercise.OpenTo?.includes("events"))} onClosed={() => void refreshExercise(exercise.ID)} onManage={accessWaits ? needSecondFactor : () => setDialog("access")} />
    : permissions.write && <AccessCard moduleId={null} version={0} onManage={() => {}} />
  const pageData = {
    accessCard,
    solveCard: exercise && <SolveCheckCard read={solve} />,
    authorNamed: exercise ? viewsAccess : Boolean(permissions.write),
    ownerField,
    identityForm: editor.identityForm, exercise, publishedVersion, publishedAt,
    status: exercise ? headerStatus({ ...exercise, HasChanges: (!readOnly || showsDraft) && unpublishedWork }) : "none",
    resources: editor.version?.Resources ?? null,
    usageEvents: [...actions.usageEvents.map((event) => event.Name), ...(actions.otherEvents ? [t("admin.exPage.action.otherEvents", { count: actions.otherEvents })] : [])],
    statisticsFor: exercise && rights.viewUsage && !isVersion ? exercise.ID : null,
    autoFocusName: !exerciseId,
    cover: editor.version?.Cover ?? exercise?.Cover,
    viewing: !editing && Boolean(exercise),
  }

  return <ModuleReadsContext.Provider value={{ flagPolicy: permissions.write, variantStats: rights.viewUsage, standContent: exercise?.Permissions?.CanEdit !== false }}><FileDownloadsContext.Provider value={rights.downloadFiles}><ExerciseIdProvider value={exercise?.ID ?? exerciseId}><DevicePersistenceProvider value={devicePersistence}><ResourcesConfigProvider value={resourcesConfig}><ResourcesConfigLoadingProvider value={permissions.write && !isVersion && !capabilitiesDone}><EditorPositionProvider position={position} onChange={updatePosition}>
    <LabCapabilitiesProvider value={labCapabilities}><GatewayLimitProvider value={maxGateways}><ConsoleCablesAvailableProvider value={consoleCables}><KernelLogAvailableProvider value={kernelLog}>
    <EditorProvider form={editor.draftForm} exerciseId={exercise?.ID ?? null} disabled={!editing || actions.busy} reading={!editing} infrastructureBlocked={!infraAllowed} showNotes={showNotes}
      resources={resourcesButton} page={pageData} onGoToField={goToField} apiRef={editorApi}>
    <div className="exercise-general-screen">
      <EditorHeader
        mode={headerMode}
        title={exercise ? selectedName : t("admin.ex.create.title")}
        badge={badge}
        meta={!isVersion && <>
          {openToMarks(exercise?.OpenTo, t).length > 0 && <OpenToCell marks={openToMarks(exercise?.OpenTo, t)} />}
          <SuitabilityBadge suitability={exercise?.Suitability} stateTask={exercise?.StateTask} />
        </>}
        saveStatus={saveStatus}
        permissions={{ ...permissions, delete: permissions.delete || deleteWaits }}
        archived={archived}
        publishable={exercise ? canPublishExercise({ ...exercise, HasChanges: unpublishedWork }) : false}
        publishBlockedReason={resourceBlocked ? t("exercises.res.publishBlockedShort") : undefined}
        revertable={Boolean(exercise?.PublishedVersionID && unpublishedWork)}
        busy={actions.busy || editor.replacementActive}
        running={actions.running}
        testAvailable={rights.test && !archived}
        usageEvents={actions.usageEvents.map((event) => event.Name)}
        otherEvents={actions.otherEvents}
        onRetrySave={() => void editor.autosave.flush()}
        onCancelNew={(event) => {
          // A draft with content is erased only after a confirmation.
          if (editor.hasLocalDraft()) { event.preventDefault(); setCancelNewAsk(true); return }
          leave.allowNavigation()
          void editor.autosave.discard()
        }}
        activeTestUntil={activeDeploy?.ExpiresAt ?? null}
        onOpenTest={activeDeploy ? () => openTest() : undefined}
        onTest={onTest}
        testing={starting}
        onSolve={exercise && permissions.write && !archived && solve.view?.Available && !solveActive(solve.view.Check) ? () => setDialog("solve") : undefined}
        solveBlockedReason={solveBlocked ? t("exercises.solve.noVpn") : undefined}
        booking={testBookings.bookings[0]}
        onCancelBooking={() => { setDropError(""); setDropping(testBookings.bookings[0] ?? null) }}
        onHistory={() => setDialog("history")}
        onEdit={() => setMode("edit")}
        onDone={() => void actions.done()}
        saveBlockedReason={saveBlockedReason}
        onPublish={() => void actions.publish()}
        onSnapshot={() => setDialog("snapshot")}
        onRevert={() => { actions.clearConfirmError(); setDialog("revert") }}
        onImportUpdate={exercise && permissions.write && !archived && !isVersion && !readOnly && !editor.replacementActive ? () => setDialog("import") : undefined}
        onAssistant={brain && exercise && sourceVersion && permissions.write && !archived && !isVersion && !readOnly ? () => router.push(`/cyber-brain/?from=${encodeURIComponent(exercise.ID)}&version=${encodeURIComponent(sourceVersion)}`) : undefined}
        onExport={() => setDialog("export")}
        onArchive={() => { actions.clearConfirmError(); setDialog("archive") }}
        onUnarchive={() => void actions.unarchive()}
        onDelete={deleteWaits ? needSecondFactor : () => { actions.clearConfirmError(); setDialog("delete") }}
        onPreview={permissions.write && !archived && !isVersion && !readOnly && exercise ? () => void actions.test(position.variant).then((target) => {
          if (!target) return
          leave.allowNavigation()
          router.push(walkthroughHref(target.exerciseId, target.versionId, target.variantId))
        }) : undefined}
        onDuplicate={exercise && access && canDuplicate(exercise, access) ? () => setDialog("duplicate") : undefined}
      />
      {editor.replacementActive && <div className="exercise-import-strip" role="status"><span><Spinner size="sm" />{replacementError ? t(replacementError) : (editor.replacementRecovery?.state === "unknown" || editor.replacementRecovery?.jobID && !replacementJob ? t("admin.exImport.update.unknown") : replacementJob?.state === "running" ? importStageText(replacementJob) : t("admin.exImport.update.fenced"))}</span><Button type="button" variant="outline" onClick={() => { setReplacementError(null); setDialog("import") }}>{t("admin.exImport.update.reopen")}</Button></div>}
      {readOnly && (!showsDraft || returnUrl) && <ReadOnlyBanner returnUrl={returnUrl} draft={showsDraft} hasEvents={access === null || access.Events.length > 0} />}
      {returnUrl && justDone && <EventReturnCallout returnUrl={returnUrl} kind={justDone} />}
      {!infraAllowed && !readOnly && <InfrastructureBlockedNote />}
      {isVersion && version && exercise && <VersionBanner
        label={t("admin.exPage.version.banner", { date: formatExerciseDateTime(version.PublishedAt ?? version.CreatedAt) })}
        canRestore={permissions.write && !archived}
        busy={actions.busy}
        onBack={() => void actions.openVersion(null)}
        onRestore={() => { actions.clearConfirmError(); setDialog("restore") }} />}
      {!isVersion && editor.conflict && <DraftConflictBanner conflict={editor.conflict} onReload={() => { setReloadError(""); setDialog("reload") }} />}
      {!isVersion && archived && <ArchivedBanner canUnarchive={permissions.archive} busy={actions.busy} unarchiving={actions.running === "unarchive"} onUnarchive={() => void actions.unarchive()} />}
      <Form {...editor.draftForm}>
        {/* Image uploads live here, above the device cards: collapsing or switching panels never stops one; leaving the editor does. */}
        <ImageUploadsProvider canWrite={permissions.write && !readOnly} flush={() => editor.autosave.flush()} onNeedName={showNameField}>
        {/* exercise-view: viewing (not a busy edit) shows values as read-only text, not as dimmed empty inputs. */}
        <form method="post" ref={formRef} noValidate onSubmit={(event) => event.preventDefault()} className={`editor-form${editing ? "" : " exercise-view"}`}>
          <EditorShell />
        </form>
        </ImageUploadsProvider>
      </Form>
    </div>

    {dialog === "test" && <TestStartDialog variants={getTestVariants()} current={testFor ?? position.variant} expected={editor.draftForm.getValues("ExpectedMinutes")} busy={actions.busy} onStart={startTest} onClose={() => { setDialog(null); setTestFor(null) }} sizeOf={testSize} bookings={testBookings.bookings} onBooked={() => void testBookings.reload()} />}
    <SolveStartDialog open={dialog === "solve"} start={startSolve} onClose={() => setDialog(null)} />
    <ConfirmDialog open={dropping !== null} tone="danger" busy={dropBusy} error={dropError} title={t("exercises.book.cancelTitle")} description={t("exercises.book.cancelDescription")}
      confirmLabel={t("exercises.book.cancel")} busyLabel={t("exercises.book.cancelling")} cancelLabel={t("exercises.book.keep")} onCancel={() => setDropping(null)} onConfirm={() => void dropBooking()} />
    {dialog === "history" && exercise && <HistoryDialog exerciseId={exercise.ID} viewingVersionId={versionId}
      onClose={() => setDialog(null)}
      onView={(target) => { setDialog(null); void actions.openVersion(target) }} />}
    {dialog === "snapshot" && <SnapshotDialog busy={actions.busy} onCancel={() => setDialog(null)}
      onConfirm={(note) => void actions.snapshot(note).then((ok) => { if (ok) setDialog(null) })} />}
    <ConfirmDialog open={dialog === "revert"} busy={actions.busy} error={actions.confirmError} tone="danger" cancelLabel={t("admin.exPage.dialog.cancel")}
      title={t("admin.exPage.revert.title")} description={t("admin.exPage.revert.description")} confirmLabel={t("admin.exPage.revert.confirm")} busyLabel={t("admin.exPage.revert.busy")}
      onCancel={() => setDialog(null)} onConfirm={() => void actions.revert().then((ok) => { if (ok) setDialog(null) })} />
    {version && <ConfirmDialog open={dialog === "restore"} busy={actions.busy} error={actions.confirmError} tone="danger" cancelLabel={t("admin.exPage.dialog.cancel")}
      title={t("admin.exPage.restore.title", { date: formatExerciseDateTime(version.PublishedAt ?? version.CreatedAt) })}
      description={t("admin.exPage.restore.description")} confirmLabel={t("admin.exPage.restore.confirm")} busyLabel={t("admin.exPage.version.restoring")}
      onCancel={() => setDialog(null)} onConfirm={() => void actions.restore(version.ID).then((ok) => { if (ok) setDialog(null) })} />}
    <ConfirmDialog open={dialog === "archive"} busy={actions.busy} error={actions.confirmError} tone="danger" cancelLabel={t("admin.exPage.dialog.cancel")}
      title={t("admin.exPage.archive.title")} description={t("admin.exPage.archive.description")} confirmLabel={t("admin.exPage.archive.confirm")} busyLabel={t("admin.exPage.archive.busy")}
      onCancel={() => setDialog(null)} onConfirm={() => void actions.archive().then((ok) => { if (ok) setDialog(null) })} />
    <ConfirmDialog open={dialog === "delete"} busy={actions.busy} error={actions.confirmError} tone="danger" cancelLabel={t("admin.exPage.dialog.cancel")}
      title={t("admin.exPage.delete.title")} description={t("admin.exPage.delete.description")} confirmLabel={t("admin.exPage.delete.confirm")} busyLabel={t("admin.exPage.delete.busy")}
      onCancel={() => setDialog(null)} onConfirm={() => void actions.remove().then((ok) => { if (ok) setDialog(null) })} />
    {dialog === "import" && exercise && <ImportDialog fixedExercise={{ ID: exercise.ID, Name: selectedName }}
      onClose={() => setDialog(null)} prepareReplacement={editor.prepareImportReplacement} cancelReplacement={editor.cancelImportReplacement}
      recordDispatch={editor.recordImportDispatch} onReconcile={editor.reconcileImportReplacement} />}
    {dialog === "export" && exercise && <ExportDialog exerciseIds={[exercise.ID]} hasSources={Boolean(exercise.Sources)} onClose={() => setDialog(null)} />}
    {dialog === "access" && exercise && <ModuleAccessDialog moduleId={exercise.ID} abilities={{ add: manages, share: Boolean(granted?.CanShareAccess), handOver: Boolean(granted?.CanHandOver), nameAuthor: Boolean(granted?.CanNameAuthor), until: granted?.AccessUntil ?? null }} onClose={() => { setDialog(null); setAccessVersion((n) => n + 1) }} onAuthorChanged={() => void refreshExercise(exercise.ID)}
      onHandedOver={() => void refreshExercise(exercise.ID)} />}
    {dialog === "duplicate" && exercise && <DuplicateDialog module={{ ID: exercise.ID, Name: exercise.Name }} onClose={() => setDialog(null)} />}
    <RunningLabsDialog open={limitReached !== null && limitReached.items.length > 0} items={limitReached?.items ?? []} onExpired={() => void activeDeploys.refresh()}
      description={t("admin.exTest.limitDescription", { n: limitReached?.items.filter((item) => !item.Expired).length ?? 0, max: maxTests })}
      onClose={() => setLimitReached(null)}
      onEnded={(id) => { activeDeploys.forget(id); setLimitReached((current) => current && { ...current, items: current.items.filter((item) => item.DeployID !== id) }) }} />
    <ConfirmDialog open={dialog === "reload"} busy={reloading} error={reloadError} tone="danger" cancelLabel={t("admin.exPage.dialog.cancel")}
      title={t("admin.exPage.conflict.confirmTitle")} description={t("admin.exPage.conflict.confirmDescription")}
      confirmLabel={t("admin.exPage.conflict.reload")} busyLabel={t("admin.exPage.conflict.reloading")}
      onCancel={() => setDialog(null)}
      onConfirm={() => {
        setReloading(true)
        setReloadError("")
        void editor.reloadAfterConflict()
          .then(() => setDialog(null), (cause: unknown) => setReloadError(exerciseErrorMessage(cause)))
          .finally(() => setReloading(false))
      }} />
    <ConfirmDialog open={reloadGuard.asking} tone="danger" onCancel={reloadGuard.cancel}
      title={t("admin.reload.title")} description={t("admin.reload.body")}
      confirmLabel={t("admin.reload.confirm")} onConfirm={reloadGuard.confirm} />
    <ConfirmDialog open={cancelNewAsk} tone="danger" onCancel={() => setCancelNewAsk(false)}
      title={t("admin.ex.cancelNew.title")} description={t("admin.ex.cancelNew.description")}
      confirmLabel={t("admin.ex.cancelNew.confirm")}
      onConfirm={() => { setCancelNewAsk(false); leave.allowNavigation(); void editor.autosave.discard(); router.push("/") }} />
    <ConfirmDialog open={leaveDraft} onCancel={leave.cancelLeave}
      title={t("admin.ex.leaveNew.title")} description={t("admin.ex.leaveNew.description")}
      cancelLabel={t("admin.ex.leaveNew.stay")} confirmLabel={t("admin.ex.leaveNew.go")}
      onConfirm={leave.finishLeave} />
    <ConfirmDialog open={leaveOffline} onCancel={() => { setLeaveOffline(false); leave.cancelLeave() }}
      title={t("admin.exPage.leave.title")} description={t("admin.exPage.leave.description")}
      cancelLabel={t("admin.exPage.leave.stay")} confirmLabel={t("admin.exPage.leave.go")}
      onConfirm={() => { setLeaveOffline(false); leave.finishLeave() }} />
    </EditorProvider>
    </KernelLogAvailableProvider></ConsoleCablesAvailableProvider></GatewayLimitProvider></LabCapabilitiesProvider>
  </EditorPositionProvider></ResourcesConfigLoadingProvider></ResourcesConfigProvider></DevicePersistenceProvider></ExerciseIdProvider></FileDownloadsContext.Provider></ModuleReadsContext.Provider>
}
