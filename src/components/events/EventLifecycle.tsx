"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { TriangleAlert } from "lucide-react"
import { archiveEvent, deleteEvent, restoreEvent, type EventRow } from "@/api/events/catalog"
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { DropdownMenuItem, DropdownMenuSeparator } from "@/components/ui/dropdown-menu"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { eventErrorMessage } from "@/lib/eventErrors"

export type EventAction = "archive" | "delete" | "restore"
export type Confirming = { kind: EventAction; event: EventRow }

const eventName = (event: EventRow) => event.Name || event.Tag

/** A published event that has not finished cannot be deleted (the server refuses it too): finish or archive it first. */
function deletable(event: EventRow): boolean {
  return event.Status === "archived" || (event.LifecycleStatus !== "published" && event.LifecycleStatus !== "started")
}

function archiveWarning(event: EventRow | undefined): "moderators" | "public" | null {
  if (!event || event.Status !== "active") return null
  if (event.LifecycleStatus === "not_published" || event.LifecycleStatus === "withdrawn") return "moderators"
  return "public"
}

/** Archive or restore, and delete: the entries of an event's menu (the list row and the card). */
export function EventActionItems({ event, onAsk }: { event: EventRow; onAsk: (kind: EventAction) => void }) {
  const t = useT()
  return <>
    {event.Status === "archived"
      ? <DropdownMenuItem onSelect={() => onAsk("restore")}>{t("admin.events.action.restore")}</DropdownMenuItem>
      : <DropdownMenuItem onSelect={() => onAsk("archive")}>{t("admin.events.action.archive")}</DropdownMenuItem>}
    <DropdownMenuSeparator />
    {deletable(event)
      ? <DropdownMenuItem className="text-destructive" onSelect={() => onAsk("delete")}>{t("admin.events.action.delete")}</DropdownMenuItem>
      : <>
        <DropdownMenuItem disabled>{t("admin.events.action.delete")}</DropdownMenuItem>
        <p className="max-w-60 px-2 pb-1.5 text-xs text-muted-foreground">{t("admin.events.action.deleteBlocked")}</p>
      </>}
  </>
}

/** The confirmation of one of these actions; onDone is called after the server did it. Mounted per question. */
export function EventActionDialog({ confirming, onClose, onDone }: { confirming: Confirming | null; onClose: () => void; onDone: (kind: EventAction) => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  // The name typed to confirm a deletion: the server compares it with the event's name, the dialog only asks.
  const [typedName, setTypedName] = useState("")

  function reset() { setError(null); setTypedName("") }
  function close() { if (!busy) { reset(); onClose() } }

  async function run() {
    if (!confirming) return
    const { kind, event } = confirming
    setBusy(true)
    setError(null)
    try {
      if (kind === "archive") await archiveEvent(event.ID)
      else if (kind === "restore") {
        const result = await restoreEvent(event.ID)
        // An event archived before the schedule was kept comes back without its times: say so, do not let it pass.
        if (result.TimesLost) toast.warning(t("admin.events.restoredTimesLost"))
        else toast.success(t("admin.events.restored"))
      } else await deleteEvent(event.ID, typedName.trim())
      if (kind !== "restore") toast.success(t(kind === "archive" ? "admin.events.archived" : "admin.events.deleted"))
      reset()
      onDone(kind)
    } catch (e) {
      setError(eventErrorMessage(e))
    } finally {
      setBusy(false)
    }
  }

  const kind = confirming?.kind ?? "archive"
  const name = confirming ? eventName(confirming.event) : ""
  const warning = confirming?.kind === "archive" ? archiveWarning(confirming.event) : null
  const mismatch = typedName.trim() !== "" && typedName.trim() !== name

  return <ConfirmDialog open={confirming !== null} onCancel={close} tone={kind === "restore" ? "default" : "danger"} busy={busy}
    busyLabel={t(kind === "delete" ? "busy.deleting" : kind === "restore" ? "busy.restoring" : "busy.archiving")} error={error}
    title={t(`admin.events.${kind}.title`, { name })}
    description={t(`admin.events.${kind}.body`)}
    confirmLabel={t(`admin.events.${kind}.confirm`)}
    disabled={kind === "delete" && typedName.trim() !== name}
    onConfirm={() => void run()}>
    {warning && (
      <Alert variant={warning === "public" ? "destructive" : "warning"}>
        <TriangleAlert aria-hidden="true" className="h-4 w-4" />
        <div>
          <AlertTitle>{t(`admin.events.archive.${warning}Title`)}</AlertTitle>
          <AlertDescription>{t(`admin.events.archive.${warning}Body`)}</AlertDescription>
        </div>
      </Alert>
    )}
    {confirming?.kind === "delete" && (
      <div className="space-y-1.5">
        <label htmlFor="event-delete-name" className="text-sm font-medium text-foreground">{t("admin.events.delete.nameLabel", { name })}</label>
        <Input id="event-delete-name" value={typedName} onChange={(e) => setTypedName(e.target.value)} autoComplete="off" spellCheck={false}
          aria-invalid={mismatch} aria-describedby={mismatch ? "event-delete-name-error" : undefined} />
        {mismatch && <p id="event-delete-name-error" className="text-sm text-destructive">{t("admin.events.delete.nameMismatch")}</p>}
      </div>
    )}
  </ConfirmDialog>
}
