"use client"

import { useCallback, useEffect, useState } from "react"
import { CalendarClock } from "lucide-react"
import { ApiError } from "@/api/client"
import { getEventReservation, type ReservationResult } from "@/api/resourceCalendar"
import { Button } from "@/components/ui/button"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { t } from "@/i18n/t"
import { CODE_NO_RESERVATION, formatGBValue } from "@/lib/resourceCalendar"
import { useRole } from "@/lib/useRole"
import { CancelReservationDialog } from "./ReservationDialogs"
import { ReservationEditor } from "./ReservationEditor"
import { formatWindow } from "./resourceView"

/**
 * The resources of one event on its card: what is allocated, and the reservation editor for whoever may reserve.
 * initialOpen opens the editor at once (a just created event); onClosed says it was closed.
 */
export function EventReservationButton({ eventID, name, writable = true, initialOpen = false, onClosed }: {
  eventID: string
  name: string
  writable?: boolean
  initialOpen?: boolean
  onClosed?: () => void
}) {
  const { can } = useRole()
  const canRead = can("infrastructure.read")
  const canWrite = writable && can("infrastructure.write")
  const [editing, setEditing] = useState(initialOpen)
  const [cancelling, setCancelling] = useState(false)
  // undefined: not known yet; null: nothing is reserved.
  const [reserved, setReserved] = useState<ReservationResult | null | undefined>(undefined)
  const [failed, setFailed] = useState<{ cause: unknown } | null>(null)

  const load = useCallback(() => getEventReservation(eventID).then(
    (result) => { setReserved(result); setFailed(null) },
    (cause: unknown) => {
      if (cause instanceof ApiError && cause.code === CODE_NO_RESERVATION) { setReserved(null); setFailed(null) }
      else setFailed({ cause })
    },
  ), [eventID])
  useEffect(() => { if (canRead) void load() }, [canRead, load])

  if (!canRead) return null
  const target = { eventID, name }
  function close() {
    setEditing(false)
    onClosed?.()
  }
  return <div className="flex min-h-9 flex-wrap items-center gap-3">
    {failed ? <LoadError compact message={t("admin.events.reservation.loadError")} error={failed.cause} onRetry={() => { setFailed(null); setReserved(undefined); void load() }} />
      : reserved === undefined ? <LoadingArea compact label={t("admin.loading")} />
      : <>
        <p className="text-sm tabular-nums">{reserved
          ? t("admin.events.reservation.allocated", { gb: formatGBValue(reserved.Reservation.Size.MemoryBytes), window: formatWindow(reserved.Reservation.From, reserved.Reservation.To) })
          : t("admin.events.reservation.none")}</p>
        {canWrite && <Button type="button" variant="outline" size="sm" onClick={() => setEditing(true)}><CalendarClock className="mr-2 h-4 w-4" aria-hidden />{t("admin.resources.editor.open")}</Button>}
      </>}
    <ReservationEditor target={editing && canWrite ? target : null} canWrite={canWrite} onClose={close} onSaved={(done) => { void load(); if (done) close() }}
      onCancelReservation={() => { close(); setCancelling(true) }} />
    <CancelReservationDialog target={cancelling ? target : null} onCancel={() => setCancelling(false)} onDone={() => { setCancelling(false); void load() }} />
  </div>
}
