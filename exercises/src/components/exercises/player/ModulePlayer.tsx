"use client"

// The module player, on the catalog's trial run of a variant. Steps at the left with the progress under them, the task in
// the middle and, beside it, the windows into the lab the person opened; the time of the run in the top bar.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react"
import Link from "next/link"
import { useRouter } from "next/navigation"
import { ArrowLeft, ArrowLeftFromLine, ArrowRight, ArrowRightFromLine, BookOpen, Check, Clock, Eye, FileText, Lock, Network, PanelLeftClose, PanelLeftOpen, Power, RotateCcw, TriangleAlert, X } from "lucide-react"

import { useT } from "@/i18n/useT"
import { destroyDeploy, listDeploys, resetDeployDevice, type DeployLastAnswer, type DeployListItem } from "@/api/exercises/deploy"
import { getExerciseCapabilities, type LabCapabilities } from "@/api/exercises/capabilities"
import { getExercise, type Exercise } from "@/api/exercises/catalog"
import { unavailableImagesOf, type ImageAvailability } from "@/api/exercises/imageCheck"
import { getVersion, type NormalizedTask, type NormalizedVariant, type Version } from "@/api/exercises/versions"
import { ErrorPage } from "@/components/ErrorPage"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { EmptyState } from "@/components/ui/empty-state"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea, Spinner } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { SelectMenu } from "@ui/controls/select-menu"
import { DeviceFailure } from "@/components/exercises/DeviceLiveInfo"
import { VpnDialog } from "@/components/exercises/VpnDialog"
import { functionalAllowed } from "@/lib/consent"
import { failedDevices, imageWarningText } from "@/lib/deviceLive"
import { exerciseErrorCode, exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref, testLabHref, testRefusedHref } from "@/lib/exerciseRoutes"
import { imageReasonText } from "@/lib/imageErrors"
import { humanAttacks } from "@/lib/labConsole"
import { appPath } from "@/lib/language"
import { stepsOf } from "@/lib/editor/steps"
import { withInheritedLists } from "@/lib/linkedVariants"
import { ERR_NOT_ENOUGH_RESERVED, isStartWithoutRoom } from "@/lib/noTestLabRoom"
import { runReadKey, STORAGE_LAB_SPLIT } from "@/lib/storageKeys"
import { formatCountdown, labChip, stateTaskView, vpnView } from "@/lib/testLab"
import { PopupBlockedError, useDeployTest } from "@/lib/useDeployTest"
import { useDossier } from "@/lib/useDossier"
import { useOtherLabsRunning } from "@/lib/useOtherLabsRunning"
import { cn } from "@/utils/cn"
import { LabCapabilitiesProvider, useLabSupport } from "@/components/exercises/editor/labCapabilities"
import { AuthorTab } from "@/components/exercises/editor/test/AuthorTab"
import { ConsoleLines } from "@/components/exercises/editor/test/ConsoleLines"
import { type DeviceActions, DeviceList, ResetDeviceDialog } from "@/components/exercises/editor/test/DeviceList"
import { DossierTab } from "@/components/exercises/editor/test/DossierTab"
import { hasIntro, ModuleIntro } from "@/components/exercises/editor/test/ModuleIntro"
import { ParticipantTask, taskKindKey } from "@/components/exercises/editor/test/ParticipantTask"
import { SchemaFull } from "@/components/exercises/editor/test/SchemaView"
import { SplitHandle } from "@/components/exercises/editor/test/SplitHandle"
import { CONSOLE_PORT, participantValues, PENDING_STATUS, STATIC_STATUS } from "@/components/exercises/editor/test/taskValues"
import { WindowGrid } from "@/components/exercises/editor/test/WindowGrid"
import { accessId, labAccess, layoutsFor, MAX_WINDOWS, type LabAccess, type WindowKind } from "@/components/exercises/editor/test/windows"
import { PlayerAnswer, StepDone, type Kept, type Question } from "./PlayerAnswer"
import { PlayerInfra, type LabState } from "./PlayerInfra"
import "./player-look.css"
import "./player.css"

/** The player's theme, on <html> while the player is open, so its dialogs, menus and toasts follow. */
function usePlayerTheme() {
  useEffect(() => {
    const root = document.documentElement
    const theme = root.getAttribute("data-theme")
    root.setAttribute("data-player", "")
    root.setAttribute("data-player-theme", "p4a")
    root.setAttribute("data-theme", "light")
    return () => { for (const name of ["data-player", "data-player-theme"]) root.removeAttribute(name); if (theme) root.setAttribute("data-theme", theme) }
  }, [])
}

const LEGEND = "legend"
/** The catalog has no points, so a hint costs nothing. */
const NO_PRICE = { price: () => undefined }
const SCREEN_PORT = -1
const ENDING_SOON_MS = 10 * 60_000
type Tab = "task" | "infra"
/** A step of the module: the legend (no tasks), one task, or neighbours the author joined. It is named by the first. */
type Step = { id: string; name: string; number: number; tasks: NormalizedTask[] }

function joinedSteps(tasks: NormalizedTask[]): Step[] {
  const at = stepsOf(tasks)
  const steps: Step[] = []
  tasks.forEach((task, index) => {
    if (steps[at[index]]) steps[at[index]].tasks.push(task)
    else steps.push({ id: task.ID, name: task.Name, number: steps.length + 1, tasks: [task] })
  })
  return steps
}
/** Nothing to answer: theory, or a task with no check, is read. */
const onlyRead = (step: Step) => step.tasks.every((task) => ["theory", "none"].includes(taskKindKey(task)))

function useMedia(query: string): boolean {
  return useSyncExternalStore(
    (notify) => { const list = window.matchMedia(query); list.addEventListener("change", notify); return () => list.removeEventListener("change", notify) },
    () => window.matchMedia(query).matches,
    () => true,
  )
}

/** The time left is read by the person: it ticks every second. */
function useSecond(on: boolean): number {
  const [now, setNow] = useState(() => Date.now())
  useEffect(() => {
    if (!on) return
    const tick = () => setNow(Date.now())
    const first = window.setTimeout(tick, 0)
    const timer = window.setInterval(tick, 1000)
    return () => { window.clearTimeout(first); window.clearInterval(timer) }
  }, [on])
  return now
}

function Mark({ done, locked, part = 0, theory = false }: { done: boolean; locked: boolean; part?: number; theory?: boolean }) {
  // Theory is told from practice by its mark: the book, green once read.
  if (theory && !locked) return <BookOpen aria-hidden="true" size={16} data-mark="theory" data-done={done || undefined} className={cn("shrink-0", done ? "text-[var(--ib-ok)]" : "text-muted-foreground")} />
  // A half-done step shows its part as a partly filled ring.
  if (!done && part > 0) return <span aria-hidden="true" className="h-4 w-4 shrink-0 rounded-full" style={{ background: `conic-gradient(var(--ib-ok) ${part * 360}deg, var(--ib-control) 0)`, mask: "radial-gradient(circle, transparent 45%, #000 50%)", WebkitMask: "radial-gradient(circle, transparent 45%, #000 50%)" }} />
  return <span aria-hidden="true" className={cn("flex h-4 w-4 shrink-0 items-center justify-center rounded-full border", done ? "border-[var(--ib-ok)] bg-[var(--ib-ok)] text-background" : "border-[var(--ib-control)]", locked && "border-0")}>
    {done ? <Check size={11} strokeWidth={3} /> : locked ? <Lock size={14} className="text-muted-foreground" /> : null}
  </span>
}

/** The steps this browser remembers as read in one run. */
function storedRead(key: string): string[] {
  try {
    const raw: unknown = JSON.parse(window.localStorage.getItem(key) ?? "[]")
    return Array.isArray(raw) ? raw.filter((id): id is string => typeof id === "string") : []
  } catch { return [] }
}

/** The server's last answers of the run, as the fields show them. */
function keptFrom(answers: DeployLastAnswer[] = []): Record<string, Kept> {
  return Object.fromEntries(answers.map(({ TaskID, Value, Options, Matches, Correct }) => [TaskID, {
    value: Value, right: Correct,
    choice: Options || Matches ? { options: Options ?? [], matches: Object.fromEntries((Matches ?? []).map((pair) => [pair.Left, pair.Right])) } : undefined,
  }]))
}

/** A deploy the list no longer knows: ended, or its lease ran out. */
class DeployGoneError extends Error {}

type Meta = { exercise: Exercise; version: Version; variant: NormalizedVariant; variantNumber: number }
type Load = { state: "loading" } | { state: "error"; cause: unknown } | { state: "ready"; meta: Meta }
/** What the page was opened with: a running deploy, or a variant to start one for. */
export type TestLabInitial = { deploy: string | null; version: string | null; variant: string | null; minutes: number | null; noLab?: boolean }
type Props = { exerciseId: string; initial: TestLabInitial }

export function ModulePlayer(props: Props) {
  const [capabilities, setCapabilities] = useState<LabCapabilities | null>(null)
  useEffect(() => {
    let cancelled = false
    getExerciseCapabilities().then((caps) => { if (!cancelled) setCapabilities(caps.LabCapabilities ?? null) }, () => undefined)
    return () => { cancelled = true }
  }, [])
  return <LabCapabilitiesProvider value={capabilities}><Run {...props} /></LabCapabilitiesProvider>
}

/** Opens the run: attaches to the one in the address, else starts one for the variant; then shows it. */
function Run({ exerciseId, initial: opened }: Props) {
  const t = useT()
  const [initial] = useState(opened)
  const deploy = useDeployTest()
  const { start, attach } = deploy
  const [load, setLoad] = useState<Load>({ state: "loading" })
  const [attempt, setAttempt] = useState(0)
  const [item, setItem] = useState<DeployListItem | null>(null)

  useEffect(() => {
    let cancelled = false
    async function open() {
      setLoad({ state: "loading" })
      try {
        let versionId = initial.version
        let variantId = initial.variant
        let running: DeployListItem | null = null
        if (initial.deploy) {
          running = (await listDeploys(exerciseId)).find((entry) => entry.DeployID === initial.deploy) ?? null
          if (!running) throw new DeployGoneError()
          versionId = running.VersionID
          variantId = running.VariantID
        }
        const exercise = await getExercise(exerciseId)
        if (!versionId) throw new DeployGoneError()
        const version = await getVersion(exerciseId, versionId)
        const index = version.Variants.findIndex((candidate) => candidate.ID === variantId)
        if (index < 0 || !version.Variants[index]) throw new DeployGoneError()
        if (cancelled) return
        // A linked variant shows what the participant gets: the answer lists it takes from its base too.
        const stored = version.Variants[index]
        const variant = withInheritedLists(stored, stored.LinkedTo ? version.Variants.find((candidate) => candidate.ID === stored.LinkedTo) : undefined)
        setItem(running)
        setLoad({ state: "ready", meta: { exercise, version, variant, variantNumber: index + 1 } })
        if (running) attach(running.DeployID, running.Tasks, running.Kind ?? "lab")
        else void start(exerciseId, versionId, variant.ID ?? "", initial.minutes ?? undefined, initial.noLab)
      } catch (cause) {
        if (!cancelled) setLoad({ state: "error", cause })
      }
    }
    void open()
    return () => { cancelled = true }
  }, [attempt, exerciseId, initial, attach, start])

  // A started run: make the address reopenable (a reload attaches instead of starting another) and learn its lease.
  const deployId = deploy.deployId
  useEffect(() => {
    if (!deployId || initial.deploy) return
    window.history.replaceState(null, "", appPath(testLabHref(exerciseId, deployId)))
    let cancelled = false
    listDeploys(exerciseId).then(
      (items) => { if (!cancelled) setItem(items.find((entry) => entry.DeployID === deployId) ?? null) },
      () => undefined,
    )
    return () => { cancelled = true }
  }, [deployId, exerciseId, initial.deploy])

  const retry = useCallback(() => {
    if (load.state === "ready") void start(exerciseId, load.meta.version.ID, load.meta.variant.ID ?? "", initial.minutes ?? undefined, initial.noLab)
    else setAttempt((n) => n + 1)
  }, [load, start, exerciseId, initial.minutes, initial.noLab])

  if (load.state === "loading") return <div className="flex h-dvh flex-col bg-background"><LoadingArea className="flex-1" label={t("admin.loading")} /></div>
  if (load.state === "error") return load.cause instanceof DeployGoneError
    ? <ErrorPage mode="page" status={404} title={t("ed.d.gone.title")} />
    : <ErrorPage mode="page" status={500} body={t("ed.d.loadFailed", { reason: exerciseErrorMessage(load.cause) })} error={load.cause} onRetry={retry} />
  return <Player meta={load.meta} deploy={deploy} item={item} retry={retry} />
}

/** The images a start could not pull, each with its reason. */
function UnavailableImages({ images }: { images: ImageAvailability[] }) {
  const t = useT()
  return <ul aria-label={t("exercises.image.unavailableList")} className="w-full max-w-xl space-y-2 text-left">
    {images.map((image) => <li key={image.Image} className="min-w-0 rounded-md border border-border px-3 py-2">
      <code className="block break-all font-mono text-xs text-foreground">{image.Image}</code>
      <span className="text-xs text-muted-foreground">{imageReasonText(image.Reason)}</span>
    </li>)}
  </ul>
}

function Player({ meta, deploy, item, retry }: {
  meta: Meta
  deploy: ReturnType<typeof useDeployTest>
  item: DeployListItem | null
  retry: () => void
}) {
  const t = useT()
  const router = useRouter()
  const support = useLabSupport()
  const { exercise, version, variant, variantNumber } = meta
  const narrative = version.Narrative
  const topology = variant.Topology
  const status = deploy.status
  const isStatic = deploy.kind === "static"
  const hasLab = !isStatic && topology.Devices.length > 0
  const wide = useMedia("(min-width: 1100px)")
  usePlayerTheme()

  const steps = useMemo<Step[]>(() => [
    ...(hasIntro(narrative) ? [{ id: LEGEND, name: t("academy.player.legend"), number: 0, tasks: [] }] : []),
    ...joinedSteps(variant.Tasks),
  ], [narrative, variant, t])
  const [selected, setSelected] = useState<string | null>(null)
  // The answers are the server's; what was changed or checked on this page stands over them.
  const [edited, setEdited] = useState<Readonly<Record<string, Kept>>>({})
  const saved = useMemo(() => keptFrom(status?.Answers), [status?.Answers])
  const kept: Readonly<Record<string, Kept>> = { ...saved, ...edited }
  // What was read survives a reload: in the browser, by the run's id, with the consent for it.
  const readKey = deploy.deployId ? runReadKey(deploy.deployId) : null
  const [memory, setMemory] = useState<{ key: string | null; read: readonly string[] }>({ key: null, read: [] })
  if (readKey && memory.key !== readKey) setMemory({ key: readKey, read: [...new Set([...storedRead(readKey), ...memory.read])] })
  useEffect(() => {
    if (!memory.key || !memory.read.length || !functionalAllowed()) return
    try { window.localStorage.setItem(memory.key, JSON.stringify(memory.read)) } catch { /* best effort */ }
  }, [memory])
  const [share, setShare] = useState(() => Number(window.localStorage.getItem(STORAGE_LAB_SPLIT)) || 34)
  const stageRef = useRef<HTMLDivElement>(null)
  const [resetting, setResetting] = useState("")
  const [finished, setFinished] = useState(false)
  const [since] = useState(() => Date.now())
  const [spent, setSpent] = useState(0)
  const [revealed, setRevealed] = useState<ReadonlySet<string>>(new Set())
  const [folded, setFolded] = useState<boolean | null>(null)
  const [tab, setTab] = useState<Tab>("task")
  const [windows, setWindows] = useState<readonly string[]>([])
  const [spread, setSpread] = useState(false)
  const [fullWindow, setFullWindow] = useState<string | null>(null)
  const [narrowWindow, setNarrowWindow] = useState<string | null>(null)
  const [authorOpen, setAuthorOpen] = useState(false)
  const [authorTab, setAuthorTab] = useState<"tasks" | "devices">("tasks")
  const [expanded, setExpanded] = useState<ReadonlySet<string>>(new Set())
  const [schemaSelected, setSchemaSelected] = useState<string | null>(null)
  const [schemaFull, setSchemaFull] = useState(false)
  const [resetDevice, setResetDevice] = useState<string | null>(null)
  const [vpnOpen, setVpnOpen] = useState(false)
  const [asked, setAsked] = useState<"end" | "restart" | null>(null)
  const [working, setWorking] = useState(false)
  const [askError, setAskError] = useState("")
  const [ended, setEnded] = useState(false)

  // The run has a fixed time: the later of what the status and the list say.
  const expiresAt = [status?.ExpiresAt, item?.ExpiresAt].filter((value): value is string => Boolean(value)).sort().at(-1) ?? null
  const now = useSecond(Boolean(expiresAt))
  const left = expiresAt ? Math.max(0, new Date(expiresAt).getTime() - now) : null
  const expired = Boolean(status?.Expired || item?.Expired) || left === 0
  const startFailed = Boolean(deploy.error)
  // No place for the lab (taken between the check and the start): back to the module, whose start dialog tells what to do.
  const refused = startFailed && isStartWithoutRoom(deploy.errorCause)
  useEffect(() => { if (refused) router.replace(testRefusedHref(exercise.ID, variant.ID)) }, [refused, router, exercise.ID, variant.ID])
  const labFailed = !expired && (startFailed || status?.Phase === "Failed" || status?.Phase === "Error")
  const running = !labFailed && !expired && (isStatic || Boolean(status?.Ready))
  const state: LabState = labFailed ? "failed" : running ? "running" : "starting"
  const endingAt = status?.EndingAt ?? item?.EndingAt ?? null
  const ending = !expired && (Boolean(endingAt) || (left !== null && left <= ENDING_SOON_MS))
  const othersRunning = useOtherLabsRunning(asked === "end" ? deploy.deployId : null, 1)
  const dossier = useDossier(hasLab ? deploy.deployId : null, running)

  const access = useMemo(() => (hasLab ? labAccess(topology, status) : []), [hasLab, topology, status])
  const openWindows = labFailed || expired ? [] : windows.flatMap((id) => access.find((entry) => entry.id === id) ?? [])
  const beside = openWindows.length > 0

  const openWindow = (id: string) => {
    // A wide screen asks to close one first; a narrow one shows one window at a time, so the oldest gives way.
    if (wide && !windows.includes(id) && windows.length >= MAX_WINDOWS) { toast.error(t("ed.d.win.limit", { max: MAX_WINDOWS })); return }
    setWindows((current) => current.includes(id) ? current : current.length < MAX_WINDOWS ? [...current, id] : [...current.slice(1), id])
    setNarrowWindow(id)
  }
  const closeWindow = (id: string) => {
    setWindows((current) => current.filter((entry) => entry !== id))
    setFullWindow((current) => current === id ? null : current)
    setNarrowWindow((current) => current === id ? null : current)
  }
  const closeAll = () => { setWindows([]); setFullWindow(null); setNarrowWindow(null); setSpread(false) }

  const found = selected === null ? 0 : steps.findIndex((entry) => entry.id === selected)
  const index = Math.max(0, found)
  const step = steps[index]
  const task = step?.tasks[0] ?? null
  const questionsOf = (entry: NormalizedTask): Question[] => (entry.Kind !== "theory" && !entry.Check.State && entry.Check.Answer ? [{ id: entry.ID, answer: entry.Check.Answer, runAnswer: deploy.tasks.find((listed) => listed.TaskID === entry.ID)?.Answer }] : [])
  const serverSolved = new Set([...(status?.SolvedTaskIDs ?? item?.SolvedTaskIDs ?? [])])
  /** How much of a step is done, 0 to 1: the share of its right questions; a step without questions is read or checked. */
  const partOf = (entry: NormalizedTask) => {
    if (serverSolved.has(entry.ID)) return 1
    const questions = questionsOf(entry)
    if (questions.length === 0) return memory.read.includes(entry.ID) ? 1 : 0
    return questions.filter((question) => kept[question.id]?.right === true).length / questions.length
  }
  const taskSteps = steps.filter((entry) => entry.tasks.length > 0)
  // Theory joined to questions is not counted: a step is done when all its questions are.
  const counted = (entry: Step) => { const asked = entry.tasks.filter((item) => item.Kind !== "theory"); return asked.length ? asked : entry.tasks }
  const stepPart = (entry: Step) => {
    const items = counted(entry).map((item) => ({ part: partOf(item), size: Math.max(1, questionsOf(item).length) }))
    return items.length ? items.reduce((sum, item) => sum + item.part * item.size, 0) / items.reduce((sum, item) => sum + item.size, 0) : 0
  }
  const done = (entry: Step) => entry.tasks.length > 0 && stepPart(entry) === 1
  const solvedIds = new Set(variant.Tasks.filter((entry) => partOf(entry) === 1).map((entry) => entry.ID))
  const taskByKey = new Map(variant.Tasks.map((entry) => [entry.Key, entry]))
  const stepWith = (item: NormalizedTask) => taskSteps.find((entry) => entry.tasks.includes(item))
  // Theory a later step waits for is passed with its step.
  const passed = (item: NormalizedTask) => { const home = stepWith(item); return item.Kind === "theory" && home ? done(home) : partOf(item) === 1 }
  const lockedBy = (entry: NormalizedTask) => partOf(entry) === 1 ? [] : entry.Requires.map((key) => taskByKey.get(key)).filter((other): other is NormalizedTask => other !== undefined && !passed(other))
  const stepLocked = (entry: Step) => entry.tasks.length > 0 && !done(entry) && counted(entry).every((item) => lockedBy(item).length > 0)
  const total = taskSteps.length
  const count = taskSteps.filter(done).length
  const percent = total ? Math.round(taskSteps.reduce((sum, entry) => sum + stepPart(entry), 0) / total * 100) : 0
  const stepsDone = t("academy.player.stepsDone", { done: count, total })
  const select = (id: string) => { setSelected(id); setFinished(false); setTab("task") }
  const go = (at: number) => { const next = steps[at]; if (next) select(next.id) }
  const keep = (questionId: string, next: Kept) => setEdited((current) => ({ ...current, [questionId]: next }))
  const markRead = (id: string) => setMemory((current) => ({ ...current, read: [...new Set([...current.read, id])] }))
  const finish = () => { setSpent(Date.now() - (item?.CreatedAt ? new Date(item.CreatedAt).getTime() : since)); setFinished(true); setTab("task") }

  const ask = (what: "end" | "restart") => { setAskError(""); setAsked(what) }
  /** Every machine goes back to its start; the run, its answers and its progress stay. */
  async function restart() {
    if (!deploy.deployId) return
    setWorking(true)
    setAskError("")
    try {
      const nodes = topology.Devices.filter((entry) => entry.Type === "node")
      const failed: string[] = []
      for (const [at, device] of nodes.entries()) {
        setResetting(t("academy.player.confirm.resetting", { n: at + 1, total: nodes.length }))
        try { await resetDeployDevice(deploy.deployId, device.Name) }
        catch (cause) { failed.push(device.Name + ": " + exerciseErrorMessage(cause)) }
      }
      if (failed.length > 0) { setAskError(t("admin.exLive.resetFailed", { reason: failed.join("; ") })); return }
      closeAll()
      setAsked(null)
      toast.success(t("admin.exLive.resetDone"))
    } catch (cause) {
      setAskError(t("admin.exLive.resetFailed", { reason: exerciseErrorMessage(cause) }))
    } finally {
      setWorking(false)
    }
  }
  async function end() {
    if (!deploy.deployId) { router.push(exerciseHref(exercise.ID)); return }
    setWorking(true)
    setAskError("")
    try {
      await destroyDeploy(deploy.deployId)
      if (readKey) window.localStorage.removeItem(readKey)
      setEnded(true)
      setAsked(null)
      closeAll()
      toast.success(t("exercises.answers.testStopped"))
      router.push(exerciseHref(exercise.ID))
    } catch (cause) {
      setAskError(exerciseErrorMessage(cause))
    } finally {
      setWorking(false)
    }
  }

  // A machine named in a text reads as its name; while the lab runs it opens its window.
  const resolveStatus = isStatic ? STATIC_STATUS : status ?? PENDING_STATUS
  const valuesOf = (subject: Pick<NormalizedTask, "Placeholders">) => {
    const values = participantValues(subject, resolveStatus, running && !isStatic)
    for (const placeholder of subject.Placeholders) {
      if (placeholder.Kind !== "external.link" || !placeholder.Key || !placeholder.DeviceName) continue
      const known = values.external[placeholder.Key]
      const declared = topology.Devices.find((device) => device.Name === placeholder.DeviceName)?.Access.find((entry) => entry.Kind === "http")?.Port
      values.variables[placeholder.Key] = placeholder.DeviceName
      delete values.links[placeholder.Key]
      values.external[placeholder.Key] = known ?? { device: placeholder.DeviceName, port: placeholder.Access === "terminal" ? CONSOLE_PORT : placeholder.Access === "vnc" ? SCREEN_PORT : Number(declared ?? 80) }
    }
    return values
  }
  const openTarget = (device: string, port: number, destination?: string) => {
    // Nothing to open yet: the person is shown where the lab stands.
    if (!running) { setTab("infra"); return }
    // A link to a page inside the site opens in its own tab: the window beside shows the site from its start.
    if (destination && port > 0 && port !== CONSOLE_PORT) { deploy.openLink(device, port, destination); return }
    openWindow(port === CONSOLE_PORT ? accessId("terminal", device) : port === SCREEN_PORT ? accessId("vnc", device) : accessId("http", device, port))
  }

  const consoleSupport = support({ access: "terminal" })
  const windowSupport = (kind: WindowKind) => {
    const answer = kind === "http" ? support({ access: "http" }) : kind === "vnc" ? support({ access: "vnc" }) : consoleSupport
    return { allowed: answer.state !== "disabled", reason: answer.state === "disabled" ? answer.reason : "" }
  }
  const actions: DeviceActions = {
    openScreen: (device) => openWindow(accessId("vnc", device)),
    openWeb: (device, port) => openWindow(accessId("http", device, port)),
    openConsole: (device) => openWindow(accessId("terminal", device)),
    askReset: setResetDevice, openingKey: deploy.link === "opening" ? deploy.linkKey : null,
    consoleReason: consoleSupport.state === "disabled" ? consoleSupport.reason : "",
  }

  if (deploy.gone && !ended) return <ErrorPage mode="page" status={404} title={t(status?.EndingAt ? "ed.d.gone.ended" : "ed.d.gone.title")} />

  // No bottom bar: the progress stands under the steps (under the step's chooser on a phone), the time in the top bar.
  const track = (className: string, thin?: boolean) => <div role="progressbar" data-ending={ending || undefined} aria-label={t("academy.player.progress")} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={stepsDone} className={cn("min-w-0 flex-1", className)}>
    <span aria-hidden="true" className={cn("block w-full overflow-hidden rounded-full bg-border", thin ? "h-1.5" : "h-2.5")}><span className="block h-full rounded-full bg-[var(--ib-ok)] transition-[width]" style={{ width: percent + "%" }} /></span>
  </div>
  const share100 = <HoverTooltip text={stepsDone}><span tabIndex={0} className="shrink-0 text-sm font-semibold tabular-nums text-foreground">{t("academy.player.percent", { n: percent })}</span></HoverTooltip>
  const timeLeft = left !== null && <div className={cn("flex shrink-0 items-center gap-2 whitespace-nowrap rounded-md px-2 py-1 text-foreground", ending && "bg-[var(--ib-warn-bg)] text-[var(--ib-warn)]")}>
    {ending && <span role="status" className="text-sm font-semibold max-lg:sr-only">{t("academy.player.line.ending")}</span>}
    <Clock aria-hidden="true" size={18} className="max-sm:hidden" />
    <span aria-label={t("academy.player.timeLeft", { time: formatCountdown(left) })} className="player-time font-semibold tabular-nums">{formatCountdown(left)}</span>
  </div>

  const narrowRail = folded ?? beside
  const inView = narrowWindow !== null && openWindows.some((entry) => entry.id === narrowWindow) ? narrowWindow : null
  const layout = layoutsFor(openWindows.length, true)[0]

  const rail = <nav aria-label={t("ed.d.rail.nav")} className={cn("player-rail hidden shrink-0 flex-col gap-0.5 overflow-y-auto border-r border-border bg-muted/30 p-2 md:flex", narrowRail ? "w-[49px]" : "w-60")}>
    {steps.map((entry) => {
      const current = entry.id === step?.id && !finished
      const at = entry.number
      const locked = stepLocked(entry)
      const task = entry.tasks.length > 0
      const button = <button key={entry.id} type="button" aria-current={current ? "step" : undefined} aria-label={task ? done(entry) ? t("academy.player.kind.done", { kind: at + ". " + entry.name }) : at + ". " + entry.name : entry.name} data-done={task ? done(entry) : undefined}
        onClick={() => { select(entry.id); setNarrowWindow(null) }}
        className={cn("flex min-h-10 items-center gap-2 rounded-md border border-transparent text-left text-sm hover:bg-muted", narrowRail ? "h-8 min-h-8 w-8 justify-center" : "w-full px-2 py-1", current && "border-border bg-background text-foreground")}>
        {/* The step's number, the same as in the title; folded, a done one stands on green and a closed one keeps its lock. */}
        <span aria-hidden="true" className={cn("flex w-4 shrink-0 items-center justify-center text-sm tabular-nums", narrowRail && done(entry) && "h-6 w-6 rounded-md bg-[var(--ib-ok)] font-semibold text-background")}>
          {!task ? <FileText size={16} /> : narrowRail && locked ? <Lock size={14} /> : at}
        </span>
        {!narrowRail && <>
          <span className="min-w-0 flex-1 leading-5">{entry.name}{locked && <span className="block text-xs font-normal leading-4 text-muted-foreground">{t("academy.player.kind.locked")}</span>}</span>
          {task && <Mark done={done(entry)} locked={locked} part={stepPart(entry)} theory={entry.tasks.every((item) => item.Kind === "theory")} />}
        </>}
      </button>
      const parts = entry.tasks.flatMap((item) => questionsOf(item))
      const tip = (task ? at + ". " + entry.name : entry.name) + (parts.length > 1 && !done(entry) ? " · " + t("academy.player.count", { done: parts.filter((question) => kept[question.id]?.right === true).length, total: parts.length }) : "")
      return narrowRail ? <HoverTooltip key={entry.id} text={tip}>{button}</HoverTooltip> : stepPart(entry) > 0 && !done(entry) ? <HoverTooltip key={entry.id} text={tip} className="flex">{button}</HoverTooltip> : button
    })}
    <div className={cn("mt-auto flex shrink-0 items-center gap-2 py-2", narrowRail ? "justify-center" : "px-2")}>{!narrowRail && track("")}{share100}</div>
    <Button type="button" variant="ghost" size={narrowRail ? "icon" : undefined} className={cn(!narrowRail && "justify-start gap-2")} aria-label={t(narrowRail ? "ed.d.rail.expand" : "ed.d.rail.collapse")} aria-expanded={!narrowRail} onClick={() => setFolded(!narrowRail)}>
      {narrowRail ? <PanelLeftOpen aria-hidden="true" size={16} /> : <><PanelLeftClose aria-hidden="true" size={16} />{t("academy.player.fold")}</>}
    </Button>
  </nav>


  const failedList = failedDevices(status?.Devices)
  const initFailedList = (status?.Devices ?? []).filter((device) => device.Bootstrap?.Phase === "failed")
  const images = deploy.error ? unavailableImagesOf(deploy.errorCause) : null
  const failure = !labFailed ? null
    : refused
      ? <LoadingArea className="min-h-0 flex-1" label={t("admin.loading")} />
      : startFailed && images
        ? <LoadError className="min-h-0 flex-1" error={deploy.errorCause} message={t("exercises.image.startRefused")} onRetry={retry} details={<UnavailableImages images={images} />} />
        : <LoadError className="min-h-0 flex-1" error={deploy.errorCause}
          message={startFailed && exerciseErrorCode(deploy.errorCause) === ERR_NOT_ENOUGH_RESERVED ? t("ed.d.fail.noFreeRoom") : startFailed ? t("ed.d.fail.startReason", { reason: exerciseErrorMessage(deploy.errorCause) }) : t("ed.d.fail.deploy")}
          help={!startFailed ? t("ed.d.fail.deployHelp") : undefined} onRetry={retry}
          details={failedList.length + initFailedList.length > 0 ? <div className="w-full max-w-xl space-y-2 text-left">
            {failedList.map((device) => <div key={device.Name} className="space-y-1"><div className="font-mono text-xs text-muted-foreground">{device.Name}</div><DeviceFailure device={device} /></div>)}
            {initFailedList.map((device) => <div key={device.Name} className="space-y-1 rounded-md bg-[var(--ib-warn-bg)] p-3 text-xs text-foreground" role="alert">
              <div className="font-mono text-muted-foreground">{device.Name}</div>
              <div>{device.Bootstrap?.Reason ? t("ed.d.dev.initFailedReason", { reason: device.Bootstrap.Reason }) : t("ed.d.dev.initFailed")}</div>
            </div>)}
          </div> : undefined} />

  // While the machines are not there, the place where they are used says so.
  const labNote = labFailed
    ? <div role="alert" className="mt-2 flex flex-wrap items-center gap-3 text-sm text-foreground"><Network aria-hidden="true" size={16} className="shrink-0 text-destructive" /><span>{t("academy.player.line.failed")}</span><Button type="button" variant="outline" onClick={retry}>{t("academy.player.lab.retry")}</Button><Button type="button" variant="ghost" onClick={() => setTab("infra")}>{t("academy.player.line.details")}</Button></div>
    : <p role="status" className="mt-2 flex items-center gap-2 text-sm text-muted-foreground"><Spinner size="sm" />{t("academy.player.line.starting")}</p>

  const introValues = valuesOf({ Placeholders: narrative?.Placeholders ?? [] })
  const openingIn = (values: ReturnType<typeof valuesOf>) => deploy.link === "opening" && deploy.linkKey
    ? Object.entries(values.external).find(([, target]) => `${target.device}:${target.port}` === deploy.linkKey)?.[0] ?? null : null

  // The same words inside an answer's row, where the field will be.
  const rowWait = labFailed
    ? <div role="alert" className="flex flex-wrap items-center gap-2 py-1 text-sm text-foreground"><Network aria-hidden="true" size={16} className="shrink-0 text-destructive" /><span>{t("academy.player.line.failed")}</span><Button type="button" variant="outline" onClick={retry}>{t("academy.player.lab.retry")}</Button><Button type="button" variant="ghost" onClick={() => setTab("infra")}>{t("academy.player.line.details")}</Button></div>
    : <p role="status" className="flex items-center gap-2 text-sm text-muted-foreground"><Spinner size="sm" />{t("academy.player.line.starting")}</p>

  /** One task on the sheet; `bare`: one of several of a step, so its question goes into the answer's row. */
  const itemView = (item: NormalizedTask, number: number, bare: boolean) => {
    const values = valuesOf(item)
    const stateView = item.Check.State ? stateTaskView(item, status?.StateTasks?.find((entry) => entry.TaskID === item.ID), topology.Devices, status) : null
    const solvedAt = partOf(item) !== 1 ? null : stateView?.solvedAt ? new Date(stateView.solvedAt).getTime() : true
    const questions = questionsOf(item)
    const randomFlag = isStatic && item.Check.Answer?.Type === "flag" && (item.Check.Answer.Values ?? []).length === 0
    const answer = (asked: Question[]) => <PlayerAnswer deployId={deploy.deployId ?? ""} questions={asked} kept={kept} solved={serverSolved.has(item.ID)} bare={bare} onKeep={keep}
      waiting={!running || !deploy.deployId ? rowWait : undefined}
      note={randomFlag ? t("ed.d.answer.random") : undefined} />
    const answerSlot = questions.length > 0 ? bare ? (question: ReactNode) => answer(questions.map((entry) => ({ ...entry, label: question }))) : answer(questions)
      : partOf(item) === 1 && !(bare && item.Kind === "theory") ? <StepDone /> : undefined
    return <ParticipantTask key={item.ID} task={item} number={number} bare={bare} values={values} deployId={deploy.deployId} labReady={running}
      answerSlot={answerSlot} slotWaits={questions.length > 0} waitingForLab={!running} waitNote={labNote}
      locked={lockedBy(item).map((entry) => ({ key: entry.Key, name: entry.Name }))}
      randomFlag={randomFlag} solvedAt={solvedAt} stateView={stateView} openingKey={openingIn(values)}
      onSolved={markRead} onOpenExternal={(target, destination) => openTarget(target.device, target.port, destination)} revealed={revealed}
      hintUse={NO_PRICE} onReveal={(id) => setRevealed((current) => new Set(current).add(id))}
      onGoTo={(key) => { const target = taskByKey.get(key); const home = target && stepWith(target); if (home) select(home.id) }} />
  }
  /** Several items on one step: what is read, then each question in its row; a thin line closes every question. */
  const stageView = (stage: Step) => <div className="space-y-4">
    <header className="flex flex-wrap items-center gap-2.5 pb-2">
      <span aria-hidden="true" className="flex h-8 min-w-8 items-center justify-center rounded-md bg-secondary/60 px-1 text-sm font-semibold text-foreground">{stage.number}</span>
      <h2 className="text-2xl font-semibold leading-8 text-foreground">{stage.name}</h2>
    </header>
    {stage.tasks.map((item, at) => {
      const asks = item.Kind !== "theory"
      const after = at > 0 && stage.tasks[at - 1].Kind !== "theory"
      return <div key={item.ID} className={cn((after || (at === 0 && asks)) && "border-t border-border pt-4", asks && at === stage.tasks.length - 1 && "border-b pb-4")}>{itemView(item, stage.number, true)}</div>
    })}
    {onlyRead(stage) && done(stage) && <StepDone />}
  </div>

  const taskView = !step ? <EmptyState picture="list" className="min-h-0 flex-1" message={t("ed.d.noTasks")} />
    : finished
      ? <div className="mx-auto w-full max-w-[45rem] space-y-5">
        <div className="space-y-1">{count === total && <p className="flex items-center gap-2 text-sm text-muted-foreground"><Check aria-hidden="true" size={16} />{t("academy.player.end.kicker")}</p>}
          <h2 className="text-2xl font-semibold text-foreground">{count === total ? t("academy.player.end.title", { name: exercise.Name }) : t("academy.player.summary")}</h2></div>
        <dl className="flex gap-8">{[[t("academy.player.end.steps"), t("academy.player.count", { done: count, total })], [t("academy.player.end.time"), t("academy.player.end.minutes", { n: Math.max(1, Math.round(spent / 60_000)) })]].map(([label, value]) =>
          <div key={label}><dd className="text-2xl font-semibold tabular-nums text-foreground">{value}</dd><dt className="text-sm text-muted-foreground">{label}</dt></div>)}</dl>
        <ul>{taskSteps.map((entry) => <li key={entry.id} className="flex items-center gap-2 border-t border-border py-2 text-sm"><Mark done={done(entry)} locked={false} part={stepPart(entry)} /><span className="min-w-0 flex-1">{entry.name}</span>{!done(entry) && <span className="shrink-0 text-muted-foreground">{t("academy.player.notDone")}</span>}</li>)}</ul>
        {hasLab && running && <div className="flex flex-wrap items-center gap-3 rounded-lg bg-muted p-3 text-sm"><p className="min-w-0 flex-1">{t("academy.player.end.stillRunning")}</p><Button type="button" variant="outline" onClick={() => ask("end")}>{t("academy.player.end.short")}</Button></div>}
      </div>
      : !task
        ? <div className="mx-auto w-full max-w-[45rem]"><ModuleIntro narrative={narrative} drawn={version.Cover ?? exercise.Cover} name={exercise.Name} status={resolveStatus} labReady={running && !isStatic} openingKey={openingIn(introValues)}
          values={introValues} onOpenExternal={(target, destination) => openTarget(target.device, target.port, destination)} title={t("academy.player.legend")} /></div>
        : <div key={step.id} className="mx-auto w-full max-w-[45rem]">{step.tasks.length > 1 ? stageView(step) : itemView(task, step.number, false)}</div>

  const last = index === steps.length - 1
  const unread = step !== undefined && task !== null && onlyRead(step) && !done(step)
  // What is done and what is not, at any time: it ends nothing (the red button does).
  const summary = <Button type="button" variant="outline" onClick={finish}>{t("academy.player.summary")}</Button>
  const forward = finished ? <Button asChild><Link href={exerciseHref(exercise.ID)}>{t("academy.player.back")}</Link></Button>
    : unread ? <div className="flex gap-2">{last && summary}<Button type="button" onClick={() => step.tasks.forEach((item) => markRead(item.ID))}>{t("academy.player.read")}</Button></div>
      : last ? summary
        : <Button type="button" variant={!task || done(step) ? "default" : "outline"} onClick={() => go(index + 1)}>{t("academy.player.next")}<ArrowRight aria-hidden="true" size={16} /></Button>

  const deviceDown = hasLab && running ? (status?.Devices ?? []).filter((device) => device.Bootstrap?.Phase === "failed").map((device) => device.Name).join(", ") : ""
  const tabs: Tab[] = ["task", ...(hasLab ? ["infra" as const] : [])]
  const shownTab = tabs.includes(tab) ? tab : "task"
  const column = <section aria-label={t("ed.d.task.region")} className={cn("player-column flex min-h-0 min-w-0 flex-col bg-background", !beside ? "flex-1" : wide ? "shrink-0" : "flex-1", !wide && inView !== null && "hidden")}
    style={wide && beside ? { width: (spread ? Math.min(share, 22) : share) + "%" } : undefined}>
    <div role="tablist" className="player-tabs flex shrink-0 border-b border-border px-2">
      {tabs.map((id) => <button key={id} type="button" role="tab" id={"player-tab-" + id} aria-selected={shownTab === id} onClick={() => setTab(id)}
        className={cn("-mb-px flex items-center gap-1.5 border-b-2 py-2.5 text-sm", shownTab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground")}>{t(`academy.player.tab.${id}`)}
        {id === "infra" && deviceDown && <TriangleAlert role="img" aria-label={t("ed.d.chip.deviceFailed", { devices: deviceDown })} size={16} className="text-[var(--ib-warn)]" />}</button>)}
    </div>
    <div className="player-sheet flex min-h-0 flex-1 flex-col">
      <div role="tabpanel" aria-labelledby={"player-tab-" + shownTab} className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4 lg:p-6">
        {/* A test without a lab that did not start has no tab for it: the reason stands over the task. */}
        {shownTab === "task" && (!hasLab && failure ? failure : taskView)}
        {shownTab === "infra" && <div className={cn("mx-auto flex w-full max-w-[45rem] flex-col", !running && "flex-1")}>
          {failure ?? <PlayerInfra state={state} topology={topology} status={status} access={access} open={new Set(openWindows.map((entry) => entry.id))}
            vpnConnected={running && Boolean(vpnView(status).connected)} hasVpn={topology.Devices.some((device) => device.Type === "vpn_gateway")} schema={!humanAttacks(variant)} note={imageWarningText(status)}
            onStart={retry} onOpen={(entry: LabAccess) => (wide && windows.includes(entry.id) ? closeWindow(entry.id) : openWindow(entry.id))} onVpn={() => setVpnOpen(true)} onFull={() => setSchemaFull(true)} />}
          {running && !humanAttacks(variant) && <ConsoleLines topology={topology} status={status} />}
          {running && dossier.state === "ready" && dossier.dossier.Declared && <section className="mt-6 space-y-3">
            <h3 className="text-sm font-semibold text-foreground">{t("ed.d.dock.tab.dossier")}</h3>
            <DossierTab dossier={dossier} topology={topology} status={status} selected={schemaSelected} onSelect={setSchemaSelected} />
          </section>}
        </div>}
      </div>
      {/* The way through the module stands at the end of the task, always in view. */}
      <div className="player-steps shrink-0 border-t border-border px-4 py-2 lg:px-6">
        <div className="mx-auto flex w-full max-w-[45rem] items-center justify-between gap-3">
          <Button type="button" variant="outline" disabled={index === 0 && !finished} onClick={() => go(finished ? steps.length - 1 : index - 1)}><ArrowLeft aria-hidden="true" size={16} />{t("academy.player.prev")}</Button>
          {forward}
        </div>
      </div>
    </div>
  </section>

  const widen = wide && <HoverTooltip text={t(spread ? "academy.player.narrower" : "academy.player.wider")}><Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-pressed={spread} aria-label={t(spread ? "academy.player.narrower" : "academy.player.wider")} onClick={() => setSpread(!spread)}>
    {spread ? <ArrowRightFromLine aria-hidden="true" size={16} /> : <ArrowLeftFromLine aria-hidden="true" size={16} />}</Button></HoverTooltip>
  const work = beside && deploy.deployId && <div className={cn("flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--ib-table-head)]", !wide && inView === null && "hidden")}>
    {/* One window carries its controls in its head: the strip is there for several. */}
    {openWindows.length > 1 && <div className="flex shrink-0 items-center gap-2 border-b border-border bg-background px-2 py-1">
      <span className="flex-1" />
      {widen}
      <HoverTooltip text={t("academy.player.closeAll")}><Button type="button" variant="ghost" size="icon" aria-label={t("academy.player.closeAll")} onClick={closeAll}><X aria-hidden="true" size={16} /></Button></HoverTooltip>
    </div>}
    <div className="relative min-h-0 flex-1">
      <WindowGrid deployId={deploy.deployId} windows={openWindows} layout={layout} tools={openWindows.length === 1 ? widen || undefined : undefined} full={wide ? fullWindow : null} only={wide ? undefined : inView} onFull={setFullWindow} onClose={closeWindow} support={windowSupport} />
    </div>
  </div>

  const author = authorOpen && <aside aria-label={t("academy.player.author.title")} className={cn("flex w-full max-w-sm flex-col border-l border-border bg-background", wide ? "shrink-0" : "absolute inset-y-0 right-0 z-30")} onKeyDown={(event) => { if (event.key === "Escape") setAuthorOpen(false) }}>
    <div className="flex shrink-0 items-center gap-2 border-b border-border py-1 pl-4 pr-1"><h2 className="min-w-0 flex-1 truncate text-sm font-semibold">{t("academy.player.author.title")} · {t("admin.exDraft.variantN", { n: variantNumber })}</h2>
      <Button type="button" variant="ghost" size="icon" aria-label={t("ed.d.close")} autoFocus onClick={() => setAuthorOpen(false)}><X aria-hidden="true" size={16} /></Button></div>
    {hasLab && <div role="tablist" className="player-author-tabs flex shrink-0 gap-5 border-b border-border px-4">{(["tasks", "devices"] as const).map((id) => <button key={id} type="button" role="tab" aria-selected={authorTab === id} onClick={() => setAuthorTab(id)}
      className={cn("-mb-px border-b-2 py-2 text-sm", authorTab === id ? "border-primary text-foreground" : "border-transparent text-muted-foreground")}>{t(`academy.player.author.${id}`)}</button>)}</div>}
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto p-4">
      {authorTab === "tasks" || !hasLab ? <AuthorTab tasks={variant.Tasks} currentId={task?.ID ?? null} status={status} devices={topology.Devices} solvedIds={solvedIds} />
        : deploy.deployId ? <DeviceList topology={topology} status={status} chip={labChip(status, startFailed, topology.Devices)} deployId={deploy.deployId} author expanded={expanded}
          onToggle={(name) => setExpanded((current) => { const next = new Set(current); if (!next.delete(name)) next.add(name); return next })} actions={actions} />
          : <p className="text-sm text-muted-foreground">{t("academy.player.author.notRunning")}</p>}
    </div>
  </aside>

  const backLink = <Link href={exerciseHref(exercise.ID)} aria-label={t("academy.player.back")} className={wide ? "player-tile" : "flex h-8 w-8 items-center justify-center"}><ArrowLeft aria-hidden="true" size={18} />{wide && <span>{t("academy.player.back")}</span>}</Link>
  const tile = (icon: ReactNode, label: string, tip: string, onClick: () => void, extra: string, disabled = false) => wide
    ? <HoverTooltip text={tip}><button type="button" className={cn("player-tile", extra)} disabled={disabled} onClick={onClick}>{icon}<span>{label}</span></button></HoverTooltip>
    : <Button type="button" variant="outline" size="icon" aria-label={label} disabled={disabled} onClick={onClick}>{icon}</Button>
  const sideButtons = <>
    {backLink}
    {hasLab && tile(<RotateCcw aria-hidden="true" size={18} />, t("academy.player.restart"), t("academy.player.restartTip"), () => ask("restart"), "", !running)}
    {tile(<Power aria-hidden="true" size={18} />, t("academy.player.end.short"), t("ed.d.header.end"), () => ask("end"), "player-tile-end")}
  </>
  const authorButton = <Button type="button" variant="outline" aria-pressed={authorOpen} onClick={() => setAuthorOpen(!authorOpen)}><Eye aria-hidden="true" size={16} /><span className="hidden sm:inline">{t("academy.player.author.title")}</span><span className="sr-only sm:hidden">{t("academy.player.author.short")}</span></Button>
  return <div className="flex h-dvh flex-col bg-background text-foreground">
    <header className="player-head grid h-12 shrink-0 grid-cols-[1fr_minmax(0,auto)_1fr] items-center gap-2 border-b border-border px-2 sm:px-4">
      <div className="col-start-1 row-start-1 flex items-center gap-2">{!wide && sideButtons}</div>
      {/* The title stands in the middle of the bar whatever is at its sides. */}
      <h1 className={cn("col-start-2 row-start-1 min-w-0 truncate text-center text-sm font-semibold text-foreground sm:text-base", !wide && "sr-only sm:not-sr-only")}>{version.Variants.length > 1 ? exercise.Name + " · " + t("admin.exDraft.variantN", { n: variantNumber }) : exercise.Name}</h1>
      <div className="col-start-3 row-start-1 flex items-center gap-2 justify-self-end">{timeLeft}{authorButton}</div>
    </header>

    {deploy.link === "error" && <LoadError compact error={deploy.linkError}
      message={deploy.linkError instanceof PopupBlockedError ? t("admin.exDeploy.linkPopupBlocked") : t("admin.exDeploy.linkFailed")} onRetry={deploy.retryLink} />}

    {/* A narrow screen: the step is chosen from a list, the task and one window show in turns. */}
    {step && <div className="shrink-0 border-b border-border px-2 py-1.5 md:hidden">
      <SelectMenu value={step.id} ariaLabel={t("ed.d.rail.nav")} className="w-full" onChange={(id) => { select(id); setNarrowWindow(null) }}
        options={steps.map((entry) => { const name = entry.tasks.length ? entry.number + ". " + entry.name : entry.name; return { value: entry.id, label: done(entry) ? t("academy.player.kind.done", { kind: name }) : name } })} />
    </div>}
    <div className="flex shrink-0 items-center gap-2 px-3 py-1 md:hidden">{track("", true)}{share100}</div>
    {beside && !wide && <div className="flex shrink-0 gap-1 border-b border-border px-2 py-1.5">
      <Button type="button" className="flex-1" variant={inView === null ? "default" : "outline"} onClick={() => setNarrowWindow(null)}>{t("academy.player.narrow.task")}</Button>
      {openWindows.map((entry) => <Button key={entry.id} type="button" className="flex-1 font-mono" variant={inView === entry.id ? "default" : "outline"} onClick={() => setNarrowWindow(entry.id)}>{entry.device}</Button>)}
    </div>}

    <div className="relative flex min-h-0 flex-1">
      {expired ? <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-4 p-4">
        <EmptyState picture="list" className="min-h-0 py-0" message={t("ed.d.expired")} />
        <Button type="button" variant="destructive" onClick={() => ask("end")}>{t("ed.d.header.end")}</Button>
      </div> : <>
        {rail}
        <div ref={stageRef} className="flex min-h-0 min-w-0 flex-1">
          {column}
          {wide && beside && !spread && <SplitHandle share={share} onShare={(next) => { setShare(next); if (functionalAllowed()) window.localStorage.setItem(STORAGE_LAB_SPLIT, String(next)) }} container={stageRef} label={t("ed.d.win.split")} />}
          {work}
        </div>
        {/* Where it cannot stand beside the text, the panel opens over it and the page behind is dimmed. */}
        {!wide && authorOpen && <div aria-hidden="true" className="absolute inset-0 z-20 bg-[var(--ib-backdrop)]" onClick={() => setAuthorOpen(false)} />}
        {author}
      </>}
      {wide && <nav aria-label={t("academy.player.side")} className="player-side flex shrink-0 flex-col items-center gap-1.5 border-l border-border p-1">{sideButtons}</nav>}
    </div>

    <VpnDialog open={vpnOpen} ready={vpnView(status).ready} config={status?.VPNConfig ?? ""} connected={vpnView(status).connected} probeUrl={status?.VPNProbeURL} onClose={() => setVpnOpen(false)} />
    {topology.Devices.length > 0 && <SchemaFull open={schemaFull} onClose={() => setSchemaFull(false)} topology={topology} status={status} actions={actions} />}
    <ResetDeviceDialog deployId={deploy.deployId ?? ""} device={resetDevice} onClose={() => setResetDevice(null)} />
    <ConfirmDialog open={asked !== null} tone="danger" busy={working} error={askError} title={t(asked === "restart" ? "academy.player.confirm.restartTitle" : "ed.d.end.title")}
      description={t(asked === "restart" ? "academy.player.confirm.restartText" : isStatic ? "ed.d.end.descriptionStatic" : othersRunning ? "ed.d.end.descriptionOthers" : "ed.d.end.description")}
      confirmLabel={t(asked === "restart" ? "academy.player.restart" : "ed.d.end.confirm")} busyLabel={asked === "restart" ? resetting : t("ed.d.end.busy")} cancelLabel={t("ed.d.cancel")}
      onCancel={() => setAsked(null)} onConfirm={() => void (asked === "restart" ? restart() : end())} />
  </div>
}
