"use client"
import errorsEn from "../../../messages/errors.en.json"
import { activeCatalog } from "@/i18n/catalogs"
import { rightLabel } from "@/lib/accessModel"
import { useLang } from "@/i18n/useT"
import { ERROR_STATUSES, type ErrorStatus } from "@/api/errorJournal"
import { t } from "@/i18n/t"
import { hasMessage } from "@/i18n/hasMessage"
import { CONTROL_SHAPE } from "@/components/ui/control"
import { SelectMenu } from "@/components/ui/select-menu"
import { cn } from "@/utils/cn"

// A kind the catalog does not know yet (a newer daemon) reads "Other (kind)", never a raw message key.
export const kindLabel = (kind: string) => hasMessage(`admin.errors.kind.${kind}`) ? t(`admin.errors.kind.${kind}`) : t("admin.errors.kind.other", { kind })
export const statusLabel = (status: string) => t(`admin.errors.status.${status}`)

/** The code of an error by its English text: the journal keeps the text of the server, not the code. */
const CODES = new Map(Object.entries(errorsEn as Record<string, string>).map(([code, text]) => [text, code]))

/** Failures of background jobs carry no code; the ones that happen in practice are known by their text. */
const KNOWN: [RegExp, string][] = [
  [/^mail is not configured/, "admin.errors.known.mail"],
  [/infrastructure agent is not connected/, "admin.errors.known.agent"],
  [/database connection pool busy/, "admin.errors.known.database"],
]

/** What went wrong in the language of the page, without the place in the code the server puts in front; the whole text stays in the tooltip and on the page of the error. */
export function errorTitle(title: string): string {
  const text = title.replace(/^(?:\([^)]*\.go:[^)]*\)\s*#*\s*)+/, "").replace(/^'([^']+)'/, "$1").trim()
  const code = CODES.get(text) ?? CODES.get(text.split(" [")[0])
  if (code) return activeCatalog().errors[code] ?? text
  const refused = text.match(/^(403|429) (\S+ \S+) · \S+(?: · (\S+))?$/)
  if (refused) return refused[3] ? t("admin.errors.known.right", { right: rightLabel(refused[3]), route: refused[2] }) : t(`admin.errors.known.${refused[1]}`, { route: refused[2] })
  const known = KNOWN.find(([shape]) => shape.test(text))
  return known ? t(known[1]) : text || title
}

export const errorGroupHref = (id: string, ref?: string) => `/errors/?group=${encodeURIComponent(id)}${ref ? `&ref=${encodeURIComponent(ref)}` : ""}`

export const STATUS_TONE: Record<ErrorStatus, string> = {
  open: "bg-[var(--ib-danger-bg)] text-[var(--ib-danger)]",
  resolved: "bg-[var(--ib-ok-bg)] text-[var(--ib-ok)]",
  ignored: "bg-muted text-muted-foreground",
}

export function KindBadge({ kind }: { kind: string }) {
  useLang()
  return <span className="inline-flex whitespace-nowrap rounded-md bg-muted px-2 py-0.5 text-xs font-medium text-foreground">{kindLabel(kind)}</span>
}

/**
 * The status of a group as three choices. Every choice saves at once (the page shows it before the
 * server answers); nothing here ever disables, a pending save included. Read-only without write access.
 */
export function StatusSwitch({ status, onChange, readOnly = false, label }: {
  status: ErrorStatus
  onChange: (status: ErrorStatus) => void
  readOnly?: boolean
  label: string
}) {
  useLang()
  if (readOnly) return <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-medium", STATUS_TONE[status])}>{statusLabel(status)}</span>
  return <div role="radiogroup" aria-label={label} className={cn("inline-flex overflow-hidden", CONTROL_SHAPE)}>
    {ERROR_STATUSES.map((value) => {
      const active = value === status
      return <button key={value} type="button" role="radio" data-in-field aria-checked={active} onClick={() => { if (!active) onChange(value) }}
        className={cn("h-full px-2.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary",
          active ? STATUS_TONE[value] : "text-muted-foreground hover:bg-accent hover:text-foreground")}>
        {statusLabel(value)}
      </button>
    })}
  </div>
}

/** The same three choices in a table row: one compact menu, saved at once. */
export function StatusSelect({ status, onChange, readOnly = false, label }: { status: ErrorStatus; onChange: (status: ErrorStatus) => void; readOnly?: boolean; label: string }) {
  useLang()
  if (readOnly) return <span className={cn("inline-flex rounded-md px-2 py-0.5 text-xs font-medium", STATUS_TONE[status])}>{statusLabel(status)}</span>
  return <SelectMenu value={status} onChange={(next) => { if (next !== status) onChange(next as ErrorStatus) }} ariaLabel={label} className={cn("min-w-32 text-xs font-medium", STATUS_TONE[status])}
    options={ERROR_STATUSES.map((value) => ({ value, label: statusLabel(value) }))} />
}
