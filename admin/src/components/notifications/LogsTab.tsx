"use client"
import { useLang, useT } from "@/i18n/useT"
import { ListFilter } from "lucide-react"
import { useEffect, useMemo, useState } from "react"
import Link from "next/link"
import { apiGet, apiPost } from "@/api/client"
import { useUserNames, type UserName } from "@/lib/userNames"
import { isSmtpTest, journalTypeValues, mailTransportLabel, notifChannelLabel, notifTypeLabel } from "@/utils/notifType"
import { useNotificationTypes } from "./templateTypes"
import { DispatchJournal, type JournalRow, type JournalSource } from "@ui/notifications/journal/DispatchJournal"
import type { FilterDef } from "@ui/table/filters"
import { listEvents } from "@/api/events/catalog"
import { useRole } from "@/lib/useRole"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { deliveryErrorView } from "@/utils/smtpError"

// The platform's sending journal: the shared one (platform/ui) with the event of each record, its recipient as a person
// and the filters only the platform has.

// W7 journal fields (ScopeEventID … Targets) are optional so an older backend without them still renders the list.
type Dispatch = JournalRow & {
  RecipientUserID: string
  ScopeEventID?: string | null
  EventName?: string
  RecipientEmail?: string
  RecipientName?: string
  BroadcastID?: string | null
  UpdatedAt: string
}
const TRANSPORTS = ["event", "platform", "env"]
const EVENT_OPTIONS_LIMIT = 100
const RESEND_LIMIT = 200

type EventOption = { value: string; label: string }

// Loads the event picker options once; without events.read the filter is hidden.
function useEventOptions(enabled: boolean): EventOption[] {
  const [options, setOptions] = useState<EventOption[]>([])
  useEffect(() => {
    if (!enabled) return
    let cancelled = false
    listEvents({ pageSize: EVENT_OPTIONS_LIMIT })
      .then((page) => { if (!cancelled) setOptions(page.Items.map((event) => ({ value: event.ID, label: event.Name }))) })
      .catch(() => { /* The event filter is optional: keep it hidden on failure. */ })
    return () => { cancelled = true }
  }, [enabled])
  return options
}

const NIL_UUID = "00000000-0000-0000-0000-000000000000"

// The recipient of the details: «Name (email)», the email alone without a name, «—» with neither.
// A link to the user page only for a real user id.
function RecipientLink({ userID, name, email }: { userID?: string; name?: string; email?: string }) {
  const text = name && email ? `${name} (${email})` : name || email || "—"
  const linkable = !!userID && userID !== NIL_UUID && text !== "—"
  return (
    <>
      {linkable ? (
        <Link href={`/users/detail?id=${userID}`} className="text-foreground hover:underline">{text}</Link>
      ) : (
        <span className="text-foreground">{text}</span>
      )}
    </>
  )
}

const ERROR_RESULTS = new Set(["error", "failed"])
const hasFailedTarget = (dispatch: Dispatch) => (dispatch.Targets ?? []).some((target) => ERROR_RESULTS.has(target.Status))

// The person behind a record, resolved for the rows on screen.
function Recipient({ row, known, filter }: { row: Dispatch; known?: UserName; filter?: () => void }) {
  const t = useT()
  return <span className="block min-w-0">
    <span className="flex items-center gap-1">
      {known
        ? <Link href={known.href} className="truncate font-medium text-foreground hover:underline">{known.name}</Link>
        : row.RecipientName ? <span className="truncate font-medium text-foreground">{row.RecipientName}</span> : <span className="font-mono text-xs text-muted-foreground">{row.RecipientUserID.slice(0, 8)}</span>}
      {filter && <HoverTooltip text={t("admin.notif.logs.filterByUser")}><button type="button" aria-label={t("admin.notif.logs.filterByUser")} onClick={filter} className="admin-tap ml-0.5 inline-flex items-center rounded-sm text-muted-foreground hover:text-foreground"><ListFilter aria-hidden="true" className="h-3.5 w-3.5" /></button></HoverTooltip>}
    </span>  </span>
}

export function LogsTab() {
  const t = useT()
  const lang = useLang()
  const { can } = useRole()
  const canResend = can("notifications.broadcast")
  const eventOptions = useEventOptions(can("events.read"))
  const seesPeople = can("users.read")
  const types = useNotificationTypes()
  const [ids, setIds] = useState<string[]>([])
  const names = useUserNames(ids)

  const filters = useMemo<FilterDef[]>(() => [
    { key: "event", label: t("admin.notif.logs.event"), type: "choice", ops: ["in"], options: eventOptions },
    { key: "recipient", label: t("admin.notif.logs.recipient"), type: "text", ops: ["contains"] },
    ...(seesPeople ? [{ key: "user", label: t("admin.notif.logs.recipientUser"), type: "person" } as const] : []),
  ], [eventOptions, seesPeople, t, lang])

  const source: JournalSource<Dispatch> = {
    table: "admin.notif.logs",
    list: async (params) => {
      const page = await apiGet<{ Items?: Dispatch[] | null; Total?: number }>(`/api/notifications/dispatches?${params}`)
      setIds((page?.Items ?? []).map((row) => row.RecipientUserID))
      return page
    },
    facets: async (params) => {
      try { return (await apiGet<{ Counts?: Record<string, number> } | null>(`/api/notifications/dispatches/facets?${params}`))?.Counts ?? null } catch { return null }
    },
    detail: (id) => apiGet<Dispatch>(`/api/notifications/dispatches/${id}`),
    // A link from elsewhere (an error sample) opens that dispatch: /notifications/journal?dispatch=<id>.
    openID: () => new URLSearchParams(window.location.search).get("dispatch"),
    types: journalTypeValues(types.map((kind) => kind.Type)),
    typeLabel: notifTypeLabel,
    isTest: isSmtpTest,
    transports: TRANSPORTS,
    transportLabel: (transport) => mailTransportLabel(transport) ?? transport,
    channelLabel: notifChannelLabel,
    errorView: deliveryErrorView,
    recipient: (row, list) => <Recipient row={row} known={names[row.RecipientUserID]}
      filter={seesPeople ? () => list.setBag({ ...list.bag, user: { op: "in", v: [row.RecipientUserID] } }) : undefined} />,
    detailRecipient: (row) => <RecipientLink userID={row.RecipientUserID} name={row.RecipientName} email={row.RecipientEmail} />,
    columns: [{ key: "event", label: t("admin.notif.logs.event"), sort: "event", width: 150, cell: (d) => d.ScopeEventID ? (d.EventName || <span className="font-mono text-xs text-muted-foreground">{d.ScopeEventID.slice(0, 8)}</span>) : <span className="text-muted-foreground">—</span> }],
    filters,
    searchLabel: t("admin.notif.logs.search"),
    selectable: hasFailedTarget,
    resend: canResend ? (dispatchIDs) => apiPost<{ Results?: { DispatchID: string; Ok: boolean }[] }>("/api/notifications/dispatches/resend", { DispatchIDs: dispatchIDs }) : undefined,
    resendLimit: RESEND_LIMIT,
  }

  return <DispatchJournal source={source} />
}
