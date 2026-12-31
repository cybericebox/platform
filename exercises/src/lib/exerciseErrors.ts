/**
 * exerciseErrors.ts — FullCode → i18n key dictionary for the domain errors of
 * exercise (objectCode 9) and media (objectCode 10).
 *
 * FullCode = informCode*10000 + objectCode*100 + detailCode
 * (inform: 2=InvalidData, 3=NotFound, 4=Exists, 7=Conflict).
 * Source: AP Backend internal/model/exercise/errors.go, internal/model/media/errors.go.
 * Unknown code → generic + backend Status.Message. 401/403 never reach here
 * (they're intercepted by client.ts / RBAC gates).
 */
import { ApiError } from "@/api/client"
import { isOverloadCode, isOverloadError } from "@/api/retry"
import { DownloadHashMismatchError } from "@/api/exercises/chunkedDownload"
import { catalogError, localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"

export const ERR_EXERCISE_EXISTS = 40903
export const ERR_EXERCISE_MODIFIED = 70904
export const ERR_NO_DRAFT = 70905
export const ERR_DRAFT_ALREADY_EXISTS = 70906
/** The working copy was saved, created or discarded by someone else since the editor loaded it (context: revision, savedBy, savedAt). */
export const ERR_DRAFT_MODIFIED = 70922
/** The revision sent back is not one the server issued. */
export const ERR_DRAFT_REVISION_INVALID = 20923
export const ERR_EXERCISE_ARCHIVED = 70948
export const ERR_EXERCISE_IN_USE = 70949
export const ERR_HINTS_INVALID = 20950
export const ERR_HINT_TEXT_REQUIRED = 20951
export const ERR_INFRASTRUCTURE_NOT_ALLOWED = 70952
export const ERR_ACCESS_INVALID = 20953
export const ERR_PROPOSAL_NOT_FOUND = 30954
export const ERR_PROPOSAL_INVALID = 70955
export const ERR_PROPOSAL_DECIDED = 70956
export const ERR_EXERCISE_FORBIDDEN = 60957
/** A linked variant's own device image is not a valid reference (publish; context variant = 1-based position, device = name). */
export const ERR_DEVICE_IMAGE_INVALID = 22831

export const CODE_TO_KEY: Record<number, string> = {
  // exercise: not found / exists / conflicts
  30901: "admin.ex.err.notFound",
  30902: "admin.ex.err.versionNotFound",
  40903: "admin.ex.err.exists",
  70904: "admin.ex.err.modified",
  70905: "admin.ex.err.noDraft",
  70906: "admin.ex.err.draftExists",
  70907: "admin.ex.err.secretsNotConfigured",
  70948: "admin.ex.err.archived",
  70949: "admin.ex.err.inUse",
  // exercise: identity validation
  20908: "admin.ex.err.nameInvalid",
  20909: "admin.ex.err.descriptionTooLong",
  20910: "admin.ex.err.tagsInvalid",
  // exercise: structural validation
  20911: "admin.ex.err.noVariants",
  20912: "admin.ex.err.taskCountMismatch",
  20913: "admin.ex.err.taskNameInvalid",
  20914: "admin.ex.err.difficultyInvalid",
  20915: "admin.ex.err.flagInvalid",
  20916: "admin.ex.err.deviceNameInvalid",
  20961: "admin.ex.err.deviceNameTooLong",
  20964: "admin.ex.err.persistenceInvalid",
  20946: "admin.ex.err.deviceDisplayNameInvalid",
  20917: "admin.ex.err.deviceTypeInvalid",
  20918: "admin.ex.err.interfaceInvalid",
  20919: "admin.ex.err.connectionEndpointsInvalid",
  20927: "admin.ex.err.externalInvalid",
  20928: "admin.ex.err.connectionArity",
  // exercise: publish-time graph validation
  20920: "admin.ex.err.endpointUnresolved",
  20921: "admin.ex.err.portInUse",
  20924: "admin.ex.err.flagDeviceUnresolved",
  20942: "admin.ex.err.flagEnvConflict",
  20943: "admin.ex.err.forwardingPortInvalid",
  20929: "admin.ex.err.vpnDisabled",
  20930: "admin.ex.err.internetDisabled",
  20931: "admin.ex.err.vpnGatewayInUse",
  20932: "admin.ex.err.internetGatewayInUse",
  20933: "admin.ex.err.deviceNameDuplicate",
  20944: "admin.ex.err.addressRefInvalid",
  20945: "admin.ex.err.addressRefUnreachable",
  20947: "admin.ex.err.networkDhcpInvalid",
  20938: "admin.ex.err.taskDescriptionRequired",
  // exercise: placeholders
  20925: "admin.ex.err.placeholderInvalid",
  20926: "admin.ex.err.placeholderNode",
  // W4: hints, infrastructure, access, proposals
  20950: "exercises.err.hintsInvalid",
  20951: "exercises.err.hintTextRequired",
  70952: "exercises.err.infrastructureNotAllowed",
  20953: "exercises.err.accessInvalid",
  30954: "exercises.err.proposalNotFound",
  70955: "exercises.err.proposalInvalid",
  70956: "exercises.err.proposalDecided",
  60957: "exercises.err.forbidden",
  // test deploy
  30937: "admin.ex.err.deployNotFound",
  70958: "admin.ex.err.testDeployNoLab",
  70959: "admin.ex.err.testDeployNotReady",
  70963: "admin.ex.err.testDeployActive",
  70977: "admin.ex.err.testDeployStatic",
  30960: "admin.ex.err.noWebDevice",
  71401: "admin.ex.err.infrastructureUnavailable",
  71405: "admin.ex.err.deployNoPersistence",
  31406: "admin.ex.err.deployDeviceNotFound",
  71407: "admin.ex.err.deployDeviceRestarting",
  // media (attachments)
  31001: "admin.ex.err.fileNotFound",
  21002: "admin.ex.err.fileTooLarge",
  // media: resumable chunked upload
  31006: "admin.ex.err.uploadNotFound",
  71007: "admin.ex.err.uploadOutOfOrder",
  21008: "admin.ex.err.uploadChunkSize",
  71009: "admin.ex.err.uploadIncomplete",
  21010: "admin.ex.err.uploadHashMismatch",
  21011: "admin.ex.err.uploadInvalid",
  71003: "admin.ex.err.storageNotConfigured",
  // test lab reservations
  22516: "admin.exDeploy.lengthNotAllowed",
  72517: "admin.exDeploy.reservationFull",
  72518: "admin.exDeploy.notReady",
}

/**
 * Archive content problems on import (20978-20991; 20991: over the archive size limits; 22829: an image file that cannot be imported): they name the archive,
 * never a missing password, so the import dialog shows them under the file field.
 */
export const ARCHIVE_CONTENT_ERROR_CODES: ReadonlySet<number> = new Set([
  20978, 20979, 20980, 20981, 20982, 20983, 20984, 20985, 20986, 20987, 20988, 20989, 20990, 20991, 22829,
])

/** Console ports, serial ports, console cables and the defender block (23701-23713; 73710: no laboratory offers them). */
export const ERR_CONSOLE_UNAVAILABLE = 73710
export const ERR_OPPONENT_INVALID = 23525
/** A device's launch settings are refused at publication or start (context: variant, device, field, reason). */
export const ERR_DEVICE_LAUNCH_INVALID = 23506
const LAUNCH_REASONS = ["vm_web", "vm_terminal", "vm_only", "vm_service", "vm_unsupported", "vm_interfaces", "windows_no_delivery", "not_a_disk", "image_missing"]

/** The reason-specific text of a console or defender error (its context `reason`, `kind`, `limit`), or null for the catalog text. */
function consoleErrorText(code: number, context: Record<string, string>): string | null {
  const { reason = "", kind = "", limit = "" } = context
  const max = Number(limit) || undefined
  const by = (table: Record<string, string>) => (table[reason] ? t(table[reason], max ? { max } : undefined) : null)
  switch (code) {
    case 20915: return by({ random_not_delivered: "admin.ex.err.flagRandomNotDelivered" })
    case 23527: return SIGN_IN_REASONS.has(reason) && context.device ? t("ed.c.signIn.server", { device: context.device, problem: t(`ed.c.signIn.err.${reason}`, { max: "—" }) }) : null
    case 73511: return context.device ? t("ed.d.fail.commandUnknown", { device: context.device }) : null
    case 23701: return by({ name: "ed.c.port.val.consoleName", command: "ed.c.port.err.command", user: "ed.c.val.terminalUser", native: "ed.c.port.err.native", stdio_twice: "ed.c.port.val.stdioTwice" })
    case 23702: return by({ name: "ed.c.port.val.serialName", path: "ed.c.port.val.serialPath" })
    case 23703: return t("ed.c.port.val.nameTaken")
    case 23704: return kind === "console" || kind === "serial" ? t(kind === "console" ? "ed.c.port.val.consoleMax" : "ed.c.port.val.serialMax", { max: max ?? "—" }) : null
    case 23705: return by({ device_type: "ed.c.port.val.notNode", system: "ed.c.port.val.windows" })
    case 23707: return by({ unresolved: "admin.ex.val.endpointUnresolved", two_serial: "ed.c.port.val.cable.two_serial", two_console: "ed.c.port.val.cable.two_console", same_device: "ed.c.port.val.cable.same_device", nic: "ed.c.port.val.cable.nic" })
    case 23708: return t("admin.ex.val.portInUse")
    case 23709: return t("ed.c.port.val.cablesMax", { max: max ?? "—" })
    case 23712: return t("ed.c.port.val.portOnNetwork")
    case 23711: return by({
      seat_unknown: "ed.c.def.seat.seat_unknown", seat_no_serial: "ed.c.def.seat.seat_no_serial", topology: "ed.c.def.err.topology",
      off_limits_unknown: "ed.c.def.err.offLimitsUnknown", off_limits_repeated: "ed.c.def.err.offLimitsRepeated", off_limits_cabled: "ed.c.def.err.offLimitsCabled",
      credential_unknown: "ed.c.def.err.credentialUnknown", credential_user: "ed.c.val.terminalUser", credential_value: "ed.c.def.err.credentialValue",
      credential_repeated: "ed.c.def.val.credentialRepeated", too_many: "ed.c.def.err.tooMany",
    })
    case ERR_DEVICE_LAUNCH_INVALID: return by(Object.fromEntries(LAUNCH_REASONS.map((value) => [value, `ed.c.vm.err.${value}`])))
    case ERR_OPPONENT_INVALID: return reason.startsWith("seat_") && SEAT_REASONS.has(reason) ? t(`ed.c.def.seat.${reason}`) : null
    default: return null
  }
}

const SIGN_IN_REASONS = new Set(["not_node", "name_required", "name_taken", "task_ref", "reference", "answer"])

const SEAT_REASONS = new Set(["seat_unknown", "seat_no_serial", "seat_forbidden", "seat_repeated", "seat_operated", "seat_on_foothold", "seat_no_network", "seat_referenced", "seat_console_end"])

type EnvelopeBody = { Status?: { Code?: number; Message?: string } }

/** FullCode from the error body, or null (not an ApiError / no envelope). */
export function exerciseErrorCode(e: unknown): number | null {
  if (!(e instanceof ApiError)) return null
  const body = e.body as EnvelopeBody | null | undefined
  const code = body?.Status?.Code
  return typeof code === "number" ? code : null
}

/** Human-readable (Ukrainian) message for any exercises API error. */
export function exerciseErrorMessage(e: unknown): string {
  if (e instanceof DownloadHashMismatchError) return t("admin.exExport.hashMismatch")
  // 429 (request limiter or auth lockout): a wait message from Retry-After, whatever the code.
  if (e instanceof ApiError && e.status === 429) return localizedError(e)
  const code = exerciseErrorCode(e)
  // The overload codes always read as the one overloaded line (with its retry), not as their catalog texts.
  if (isOverloadCode(code)) return t("error.overloaded")
  if (code !== null) {
    const specific = consoleErrorText(code, errorContext(e))
    if (specific) return specific
    const key = CODE_TO_KEY[code]
    if (key) return t(key)
    const cataloged = catalogError(e)
    if (cataloged) return cataloged
    if (isOverloadError(e)) return t("error.overloaded")
    const message = ((e as ApiError).body as EnvelopeBody | null | undefined)?.Status?.Message
    if (message) return t("admin.ex.err.genericWith", { message })
  }
  if (isOverloadError(e)) return t("error.overloaded")
  return t("admin.ex.err.generic")
}

type ContextBody = { Status?: { Context?: Record<string, unknown> } }

/** The backend's public error context (Status.Context), or an empty object. */
export function errorContext(e: unknown): Record<string, string> {
  if (!(e instanceof ApiError)) return {}
  const raw = (e.body as ContextBody | null | undefined)?.Status?.Context
  const out: Record<string, string> = {}
  if (raw && typeof raw === "object") {
    for (const [key, value] of Object.entries(raw)) {
      if (typeof value === "string" && value !== "") out[key] = value
      else if (typeof value === "number") out[key] = String(value)
    }
  }
  return out
}

/** Who changed the working copy meanwhile, from a 70922: savedBy / savedAt are "" when the server named none. */
export type DraftConflict = { revision: string; savedBy: string; savedAt: string }

/** The facts of a 70922 (the working copy changed under the editor), or null for any other error. */
export function draftConflictOf(e: unknown): DraftConflict | null {
  if (exerciseErrorCode(e) !== ERR_DRAFT_MODIFIED) return null
  const c = errorContext(e)
  return { revision: c.revision ?? c.Revision ?? "", savedBy: c.savedBy ?? c.SavedBy ?? "", savedAt: c.savedAt ?? c.SavedAt ?? "" }
}

/**
 * Where a server error about one device points in the form: a 22831 (an own image that is not a valid reference) at the
 * image, a 23506 (launch settings) at the field its context names. The context names the variant by 1-based position
 * (absent: the first) and the device by name. null for another error or an unknown place.
 */
export function deviceErrorTarget(e: unknown, variants: { Topology: { Devices: { Name: string }[] } }[]): { variantIndex: number; deviceIndex: number; field: DeviceErrorField } | null {
  const code = exerciseErrorCode(e)
  if (code !== ERR_DEVICE_IMAGE_INVALID && code !== ERR_DEVICE_LAUNCH_INVALID) return null
  const context = errorContext(e)
  const variantIndex = context.variant ? Number(context.variant) - 1 : 0
  const deviceIndex = variants[variantIndex]?.Topology.Devices.findIndex((device) => device.Name === context.device) ?? -1
  if (deviceIndex < 0) return null
  const named = code === ERR_DEVICE_IMAGE_INVALID ? "image" : (context.field ?? "").split(/[.[]/)[0].toLowerCase()
  return { variantIndex, deviceIndex, field: DOCUMENT_FIELDS[named] ?? "Profile" }
}

export type DeviceErrorField = "Image" | "Access" | "Interfaces" | "Bootstrap.Script" | "System" | "VM.Firmware" | "Profile"

// The document's name of a field to the form's.
const DOCUMENT_FIELDS: Record<string, DeviceErrorField> = { image: "Image", access: "Access", interfaces: "Interfaces", bootstrap: "Bootstrap.Script", system: "System", vm: "VM.Firmware" }

/** Why an image file was refused (22829) and why the registry did not give an image up (72830). */
const IMAGE_FILE_REASONS = new Set(["gzip", "not_tar", "no_image", "multi_image", "no_amd64", "too_large", "digest_mismatch", "invalid_image", "upload_missing"])
const REGISTRY_REASONS = new Set(["needs_key", "not_configured", "unreachable", "unauthorized", "not_found", "invalid_reference", "rate_limited"])

// The codes whose reason is about an image; any other archive error words its reason itself (a key, a place in the document).
const IMAGE_REASON_CODES = new Set([22829, 72830])

function reasonText(reason: string): string | null {
  if (IMAGE_FILE_REASONS.has(reason)) return t(`admin.exImport.imageReason.${reason}`)
  if (REGISTRY_REASONS.has(reason)) return t(`exercises.image.reason.${reason}`)
  return null
}

/** Which file, field, key... an archive error is about, from its context; "" when it has none. */
export function archiveErrorDetail(e: unknown): string {
  const c = errorContext(e)
  const parts: string[] = []
  if (c.file) parts.push(c.file)
  if (c.field) parts.push(c.field)
  if (c.key) parts.push(c.task ? t("admin.exImport.errKeyInTask", { key: c.key, task: c.task }) : c.key)
  if (c.variant) parts.push(c.linked_to ? t("admin.exImport.errLinkedVariant", { variant: c.variant, linked_to: c.linked_to }) : c.variant)
  if (c.device) parts.push(c.device)
  if (c.devices) parts.push(c.devices)
  if (c.expected) parts.push(c.expected)
  if (c.reason) parts.push(reasonText(c.reason) ?? (IMAGE_REASON_CODES.has(exerciseErrorCode(e) ?? 0) ? t("exercises.image.reason.unknown") : c.reason))
  return parts.join(", ")
}

/** The inline message for an archive-content error: the catalog text plus its context, when there is one. */
export function archiveErrorMessage(e: unknown): string {
  const message = exerciseErrorMessage(e)
  const detail = archiveErrorDetail(e)
  return detail ? t("admin.exImport.errDetail", { message, detail }) : message
}
