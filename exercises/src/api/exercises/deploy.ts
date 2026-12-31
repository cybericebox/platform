/**
 * deploy.ts — per-variant test deploy.
 *
 * Routes: POST /api/exercises/:id/versions/:versionID/variants/:variantID/deploy,
 *   GET/DELETE /api/exercises/deploys/:group, POST /api/exercises/deploys/:group/extend,
 *   GET /api/exercises/test-runs/lengths.
 *
 * The deploy is async: POST returns a DeployID (the lab group) immediately and the
 * lab provisions in the background; the caller polls deployStatus until Phase is
 * "Ready" (or "Failed"), then reads the CIDRs / access URLs / VPN config to
 * resolve the task placeholders inline and offer the tester their VPN.
 *
 * A web device opens through a link: POST /api/exercises/deploys/:id/link
 * (openDeployLink) returns the endpoint https://<device>-<code>.<base>/_auth and a grant for a ready lab.
 * The grant is short-lived, so it is fetched on every click and posted in a form body (never put in a URL);
 * the lab proxy turns it into its own cookie on the lab domain, which lasts until the grant ends.
 */
import { readOnce } from "./readOnce"
import { labsChanged } from "@/lib/labsChanged"
import { apiGet, apiPost, apiDelete } from "@/api/client"

const BASE = "/api/exercises"

export type DeployPhase = "Pending" | "Queued" | "Provisioning" | "Ready" | "Failed"

/** An item of a choice or of a matching table, in the order the server gives. */
export type DeployAnswerItem = { ID: string; Text: string }

/** How a task that is not a typed value pinned for the test is answered; what is right never reaches the browser. */
export type DeployAnswer = { Type: "text" | "one" | "many" | "match"; Options: DeployAnswerItem[]; Left: DeployAnswerItem[]; Right: DeployAnswerItem[] }

/** A task the author answers in the run: a flag (Answer null) to find in the lab, or a choice, a matching or a checked text. */
export type DeployTask = { TaskID: string; Name: string; Answer?: DeployAnswer | null }

/** "static": a test without a lab (no devices), ready at once; absent from an old server = "lab". */
export type DeployKind = "lab" | "static"

export type DeployResponse = {
  DeployID: string
  Lab: string
  Kind?: DeployKind
  Tasks?: DeployTask[]
}

/** One of the caller's own active test deploys, as GET /exercises/deploys lists it. */
export type DeployListItem = {
  DeployID: string
  Lab: string
  Kind?: DeployKind
  ExerciseID: string
  VersionID: string
  VariantID: string
  CreatedAt: string
  /** When the lease ends. */
  ExpiresAt: string
  /** The lease is over but the lab is not removed yet: it can only be ended. */
  Expired?: boolean
  /** The lab is being removed; it stays in the list until it is gone. */
  Removing?: boolean
  Tasks: DeployTask[]
  /** Tasks already checked correctly; kept with the deploy, so a reload keeps the progress. */
  SolvedTaskIDs?: string[]
  /** When the run's resource reservation deletes the lab unless it is extended; null before that notice. */
  EndingAt?: string | null
}

const readDeploys = readOnce((path) => apiGet<DeployListItem[]>(path))

/** The caller's active test deploys: of one exercise, or (no argument) of all of them. */
export function listDeploys(exerciseId?: string): Promise<DeployListItem[]> {
  return readDeploys(exerciseId ? `${BASE}/deploys?exerciseID=${encodeURIComponent(exerciseId)}` : `${BASE}/deploys`)
}

/** Why a lab waits in the launch queue. */
export type QueueReason = "InFlightLimit" | "WaitingForGroup" | "WaitingForTurn" | "PreparingImages" | "InsufficientResources" | "NoSchedulableNodes" | "TenantQuota"
  | "DoesNotFitNow" | "ReservationMissing" | "ReservationNotActive" | "ReservationFull" | "NodeStarting" | "Withdrawn"

/** The lab's place in the launch queue; Position 0 means every device is already dispatched. */
export type DeployQueue = { Position: number; Length: number; Reason: QueueReason | string; Message: string; Pods: number; Pending: number }

export type SchedulingFailureReason = "ImagePull" | "CrashLoop" | "Unschedulable" | "StartupTimeout" | "DoesNotFit"

export type SchedulingFailure = { Reason: SchedulingFailureReason | string; Message: string; RestartCount: number; At: string | null; /** Reason "DependencyFailed": the device that did not start. */ Dependency?: string }

/** A device pod on its way through the scheduler; Failure clears when the pod starts. */
export type DeviceScheduling = {
  State: "Queued" | "Starting" | "Started" | "Failed" | string
  QueuedAt: string | null
  DispatchedAt: string | null
  StartedAt: string | null
  Failure: SchedulingFailure | null
}

/** Writable-layer snapshot of a device with state persistence. */
export type DeviceSnapshot = { LastSnapshotAt: string | null; RestoredAt: string | null; SizeBytes: number; Warning: string; Rescue: boolean }

/** Where the bootstrap of a device is (author and organizers only); absent for a device without one. */
export type DeviceBootstrapStatus = { Phase: "pending" | "done" | "failed" | string; Attempts: number; /** The short text of the last failure; holds no secret. */ Reason: string }

export type DeployDeviceStatus = {
  Name: string
  Ready: boolean
  Reason?: string
  /** The devices this one still waits for before it starts. */
  WaitingFor?: string[]
  /** The code of a resource limit the device hits ("device_cpu_limit"); absent when none. */
  Limit?: string
  Bootstrap?: DeviceBootstrapStatus | null
  Scheduling?: DeviceScheduling | null
  /** null for a device without state persistence. */
  Snapshot?: DeviceSnapshot | null
  /** What answers inside a virtual machine; absent until the laboratory has reported. */
  Guest?: { ClipboardAgent: boolean; GuestAgent: boolean } | null
}

export type DeployAccess = {
  Device: string
  Port: number
  Protocol: string
  URL: string
}

/** One laboratory check of a state task with its last result. Detail and Value are for the author only. */
export type DeployCheckStatus = {
  ID: string
  Known: boolean
  Passed: boolean
  FirstPassedAt: string | null
  ChangedAt: string | null
  Value: string
  Detail: string
}

/** A task checked by the state of the lab, as the author of the test sees it. */
export type DeployStateTask = {
  TaskID: string
  Key: string
  Mode: "once" | "continuous"
  /** The author may press «check now». */
  Manual: boolean
  Solved: boolean
  SolvedAt: string | null
  FirstSolvedAt: string | null
  /** Every check has a result. */
  Known: boolean
  Checks: DeployCheckStatus[]
}

/** What is in force for connections the lab starts to the VPN clients; `not_enforced` is a warning, never «blocked». */
export type VPNReverseState = "blocked" | "allowed" | "not_enforced"

/** One gateway of the lab (VPN or Internet), in the order of the lab spec; empty array for a lab without gateways. */
export type DeployGateway = {
  Name: string
  Kind: "vpn" | "internet"
  CIDR: string
  Ready: boolean
  /** VPN gateway only: devices of the lab may start connections to the participants (false: forbidden). */
  ReverseConnections?: boolean
  /** What is in force; absent when unknown and for an Internet gateway. */
  Reverse?: VPNReverseState | string
}

/** One port of one device of the lab (the device by its topology name, the port as declared). */
export type DeployPortRef = { Device: string; Port: string }

/**
 * Why a console line is down: WaitingForDevice (a device of the line is not running yet), PortDown (a port keeper does not
 * answer), PeerUnreachable (the far node cannot be reached), NodeLineLimit (the node runs the most lines it may) or Unknown.
 */
export type ConsoleLineReason = "WaitingForDevice" | "PortDown" | "PeerUnreachable" | "NodeLineLimit" | "Unknown"

/** One console line of the lab: its serial end, its console end, whether bytes flow and, while it is down, why ("" while up). */
export type DeployConsoleCable = { Serial: DeployPortRef; Console: DeployPortRef; LineUp: boolean; Reason: ConsoleLineReason | string }

/** One way to sign in to a machine of the run, as the author gave it; `Find`: the credentials are part of the task. */
export type DeploySignIn = { Device: string; Name?: string; Address?: string; Port?: number; User?: string; Password?: string; Command?: string; Find: boolean }

/** The last answer the owner of the run put in for one task and whether it was right. */
export type DeployLastAnswer = { TaskID: string; Value?: string; Options?: string[]; Matches?: { Left: string; Right: string }[]; Correct: boolean }

export type DeployStatus = {
  Phase: DeployPhase | string
  /** The owner of the run only; absent without entries and after the run. */
  SignIn?: DeploySignIn[]
  Ready: boolean
  /** Always present; the address of a gateway comes from here by its name. */
  Gateways: DeployGateway[]
  VPNConfig?: string
  Devices?: DeployDeviceStatus[]
  Access?: DeployAccess[]
  /** The author's VPN shook hands with this lab within the last three minutes. */
  VPNConnected?: boolean
  /** Time of that last handshake (ISO); absent when the VPN never connected. */
  VPNLastHandshake?: string
  /** Tester page served inside the tunnel by the lab group's VPN pod; absent until known. */
  VPNProbeURL?: string
  SolvedTaskIDs?: string[]
  /** One per task answered, for the owner of the run only; absent when there is none. */
  Answers?: DeployLastAnswer[]
  /** Tasks checked by the state of the lab (author only); absent for a variant without such tasks. */
  StateTasks?: DeployStateTask[]
  /** The lab is being removed (Phase is "Removing"). */
  Removing?: boolean
  /** Set while the lab waits in the launch queue. */
  Queue?: DeployQueue | null
  /** Lab images pulled by tag, not pinned to a digest; empty when fine. */
  ImageWarning?: string
  GroupImageWarning?: string
  /** End of the lease; with `Expired` the lab is only waiting to be removed (no VPN, no handshake). */
  ExpiresAt?: string
  Expired?: boolean
  /** When the run's resource reservation deletes the lab unless it is extended; null before that notice. */
  EndingAt?: string | null
  /** The console lines of the lab, one per console cable the laboratory made; absent for a lab without cables. */
  ConsoleCables?: DeployConsoleCable[]
}

/** What is on a console line: a login prompt, the author's program (its base name in Program) or the device's own console. */
export type DossierConsoleKind = "login" | "program" | "native"

/** One cabled line of the defender's seat: its serial port and device path, and the device and console port at the other end. */
export type DossierLink = { SerialPort: string; Path: string; Device: string; ConsolePort: string; ConsoleKind: DossierConsoleKind | string; Program: string }

/** One operator credential of the dossier, with its value (show and copy controls). */
export type DossierCredential = { Device: string; Port: string; User: string; Value: string }

/**
 * The dossier of the human defender of a test lab, as the lab was deployed. Declared is false when the variant has no defender
 * block (no dossier tab). Topology: full (the whole schema), operates (only the devices in Operates and their links) or none.
 */
export type DeployDossier = {
  Declared: boolean
  Links: DossierLink[]
  Forbidden: string[]
  Credentials: DossierCredential[]
  Topology: "full" | "operates" | "none" | string
  Operates: string[]
}

/** The dossier of a ready test lab (409 until it is ready); it carries credentials, so it is never cached beyond the page. */
export function getDeployDossier(group: string): Promise<DeployDossier> {
  return apiGet<DeployDossier>(`${BASE}/deploys/${encodeURIComponent(group)}/dossier`, { cache: "no-store" })
}

/** Start a test deploy of one variant for the chosen run length (minutes; absent: the lease in force); resolves with the deploy id to poll. */
export function deployVariant(exerciseId: string, versionId: string, variantId: string, leaseMinutes?: number, noLab?: boolean): Promise<DeployResponse> {
  return apiPost<DeployResponse>(
    `${BASE}/${exerciseId}/versions/${versionId}/variants/${variantId}/deploy`,
    { ...(leaseMinutes ? { LeaseMinutes: leaseMinutes } : {}), ...(noLab ? { NoLab: true } : {}) }
  ).then((result) => { labsChanged(); return result })
}

/** The run lengths an author may choose, shortest first, and the one taken when none is chosen. */
export type TestRunLengths = { AllowedMinutes: number[]; DefaultMinutes: number; MaxMinutes?: number; LimitFactor?: number }

export function getTestRunLengths(): Promise<TestRunLengths> {
  return apiGet<TestRunLengths>(`${BASE}/test-runs/lengths`)
}

/** Poll a running deploy's status. */
export function deployStatus(group: string): Promise<DeployStatus> {
  return apiGet<DeployStatus>(`${BASE}/deploys/${encodeURIComponent(group)}`)
}

export type DeployLink = { URL: string; Grant: string; ExpiresAt: string }

/** Which way into the device a link opens: its web port or its browser console. */
export type DeployLinkAccess = "http" | "terminal" | "vnc"

/**
 * What opens a web device (or the console of a device) of a ready test deploy: the endpoint
 * (https://<device>-<code>.<base>/_auth, no query) and a short-lived grant. The page posts the grant in a form body,
 * never in a URL (see submitGrant). An answer without a grant, or with a URL that carries a query or fragment, is
 * refused, so an old-shape link fails closed.
 */
export async function openDeployLink(group: string, device: string, port: number, access: DeployLinkAccess = "http"): Promise<DeployLink> {
  const link = await apiPost<DeployLink>(`${BASE}/deploys/${encodeURIComponent(group)}/link`, access !== "http" ? { Device: device, Access: access } : { Device: device, Port: port })
  if (typeof link?.URL !== "string" || /[?#]/.test(link.URL) || typeof link.Grant !== "string" || link.Grant === "") throw new Error("Invalid lab access answer")
  return link
}

/** Ask the laboratory to run the checks of one state task of the author's own test lab now (at most 3 a minute: 429). */
export function runDeployChecks(group: string, taskId: string): Promise<{ Asked: boolean }> {
  return apiPost<{ Asked: boolean }>(`${BASE}/deploys/${encodeURIComponent(group)}/tasks/${encodeURIComponent(taskId)}/run-checks`, {})
}

/** Tear a test deploy down. */
export function destroyDeploy(group: string): Promise<void> {
  return apiDelete<void>(`${BASE}/deploys/${encodeURIComponent(group)}`).then(labsChanged)
}

/** Ask whether a flag the author found is the one injected for a task. */
export function checkDeployFlag(group: string, taskId: string, flag: string): Promise<{ Correct: boolean }> {
  return apiPost<{ Correct: boolean }>(`${BASE}/deploys/${encodeURIComponent(group)}/check`, { TaskID: taskId, Flag: flag })
}

/** The chosen options, or the pairs of a matching table. */
export type DeployChoice = { Options: string[] } | { Matches: { Left: string; Right: string }[] }

/** Ask whether a choice or a matching the author made is the right one. */
export function checkDeployChoice(group: string, taskId: string, choice: DeployChoice): Promise<{ Correct: boolean }> {
  return apiPost<{ Correct: boolean }>(`${BASE}/deploys/${encodeURIComponent(group)}/check`, { TaskID: taskId, ...choice })
}

/** Throw the device back to its initial image (owner only); everything changed on it is lost. */
export function resetDeployDevice(group: string, device: string): Promise<void> {
  return apiPost<void>(`${BASE}/deploys/${encodeURIComponent(group)}/devices/${encodeURIComponent(device)}/reset`, {})
}

/** Switch rescue mode of a persistence device: a shell from its latest snapshot (owner only). */
export function setDeployDeviceRescue(group: string, device: string, enable: boolean): Promise<void> {
  return apiPost<void>(`${BASE}/deploys/${encodeURIComponent(group)}/devices/${encodeURIComponent(device)}/rescue`, { Enable: enable })
}
