import { integrityKinds, type IntegrityLevel, type IntegritySignal } from "@/api/events/analytics"
import { t } from "@/i18n/t"
import { getLocale } from "@/lib/language"
import { formatListDateTime } from "@/lib/locale"
import {taskDifficultyKey} from "@ui/difficulty/difficulty"

// Value formatting and the wording of the integrity signals. The wording is the event site's
// own (same terms, same sentences), so an organizer reads the same thing in both places.
const P = "admin.events.analytics"
const none = "—"
const wholeNumber = () => new Intl.NumberFormat(getLocale())
const clock = () => new Intl.DateTimeFormat(getLocale(), { hour: "2-digit", minute: "2-digit", second: "2-digit" })

export const formatCount = (value: number) => wholeNumber().format(value)
export const formatDateTime = (iso: string | null | undefined) => iso ? formatListDateTime(iso) : none
export const formatClock = (iso: string) => clock().format(new Date(iso))

export function formatDuration(seconds: number): string {
  const total = Math.max(0, Math.round(seconds))
  if (total < 60) return t(`${P}.time.seconds`, { s: total })
  const minutes = Math.floor(total / 60)
  if (total < 3600) {
    const rest = total % 60
    return rest === 0 ? t(`${P}.time.minutes`, { m: minutes }) : t(`${P}.time.minutesSeconds`, { m: minutes, s: rest })
  }
  if (total >= 86400) {
    const days = Math.floor(total / 86400)
    const restHours = Math.floor((total % 86400) / 3600)
    return restHours === 0 ? t(`${P}.time.days`, { d: days }) : t(`${P}.time.daysHours`, { d: days, h: restHours })
  }
  const hours = Math.floor(total / 3600)
  const restMinutes = Math.floor((total % 3600) / 60)
  return restMinutes === 0 ? t(`${P}.time.hours`, { h: hours }) : t(`${P}.time.hoursMinutes`, { h: hours, m: restMinutes })
}

export function formatBytes(bytes: number): string {
  const units = [["admin.labs.unit.gib", 1024 ** 3], ["admin.labs.unit.mib", 1024 ** 2], ["admin.labs.unit.kib", 1024]] as const
  for (const [key, scale] of units) if (bytes >= scale) return t(key, { value: new Intl.NumberFormat(getLocale(), { maximumFractionDigits: 1 }).format(bytes / scale) })
  return t("admin.labs.unit.b", { value: wholeNumber().format(bytes) })
}

export const percent = (part: number, whole: number) => whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%"

export const kindLabel = (kind: string) => (integrityKinds as readonly string[]).includes(kind) ? t(`${P}.integrity.kind.${kind}`) : kind
export const kindReason = (kind: string) => (integrityKinds as readonly string[]).includes(kind) ? t(`${P}.integrity.reason.${kind}`) : kind
export const levelLabel = (level: IntegrityLevel) => t(taskDifficultyKey(level))

/** One sentence per signal. */
export function signalEvidence(signal: IntegritySignal): string {
  const key = (name: string) => `${P}.integrity.evidence.${name}`
  switch (signal.Kind) {
    case "no_work": return t(key(signal.NoAccess && signal.NoLab ? "no_work_both" : signal.NoLab ? "no_lab" : "no_access"))
    case "cross_flag": return t(key(signal.Owner?.SameTask ? "cross_flag_same" : "cross_flag"), { team: signal.Owner?.TeamName ?? none, task: signal.Owner?.ChallengeName ?? none, count: signal.Count, time: formatDateTime(signal.At) })
  }
}
