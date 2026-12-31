"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useRef, useState } from "react"

import { getTestRunLengths, type TestRunLengths } from "@/api/exercises/deploy"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { SelectMenu } from "@ui/controls/select-menu"
import type { Amount, Booking } from "@/api/exercises/testLabs"
import { formatCPU, formatMemory } from "@/lib/deviceResources"
import { t } from "@/i18n/t"
import { reserveHint, ReservationDetails, ReserveButton, useReservation } from "../../Reservation"
import { runLimit } from "@/lib/runLimit"
import { useStartRoom, type SizeOf } from "./useStartRoom"
import type { TestVariantOption } from "../../ExerciseHeader"

export type TestStartDialogProps = {
  /** The variants with the reason when one cannot be started. */
  variants: TestVariantOption[]
  /** The variant open in the editor: offered first. */
  current?: number
  busy: boolean
  /** The minutes the module takes, as the draft says (0: not given). */
  expected?: number
  /** Starts the test of a variant; the page checks the draft first. */
  onStart: (variantIndex: number) => void
  onClose: () => void
  /** What a variant's test takes; without it the room is not asked beforehand. Keep the function stable. */
  sizeOf?: SizeOf
  /** The author's own booked windows. */
  bookings?: Booking[]
  onBooked?: () => void
}

const NO_STARTS: readonly string[] = []

/** The size of a machine or a lab, as the module page writes it. */
const sizeText = (amount: Amount) => t("admin.exGeneral.resourcesValue", { cpu: formatCPU(amount.CPUMillicores), memory: formatMemory(amount.MemoryBytes) })

/** What the length of the run is read from: undefined while asked, null when it could not be read. */
type Lengths = TestRunLengths | null | undefined

/** How long the run will last: the limit of the module's estimate, else the platform's default. */
export function runMinutes(expected: number, lengths: Lengths): number {
  return runLimit(expected, lengths?.MaxMinutes ?? 0, lengths?.LimitFactor) || (lengths?.DefaultMinutes ?? 60)
}

/**
 * The start of a test lab: the variant (one of many: the dot mark). How long it lives is not chosen: the module's
 * estimate or the platform's setting gives it. “Test” opens this only when no lab of the exercise is running; a running
 * one opens its test view directly.
 */
export function TestStartDialog({ variants, current, expected = 0, busy, onStart, onClose, sizeOf, bookings = [], onBooked }: TestStartDialogProps) {
  const t = useT()
  const offered = variants.find((variant) => variant.index === current && !variant.disabled) ?? variants.find((variant) => !variant.disabled) ?? variants[0]
  const [variant, setVariant] = useState(offered?.index ?? 0)
  const [lengths, setLengths] = useState<Lengths>(undefined)

  // Only the room asked beforehand and a booking need the minutes, so a failed read never blocks the start.
  useEffect(() => {
    let cancelled = false
    getTestRunLengths().then(
      (read) => { if (!cancelled) setLengths(read) },
      () => { if (!cancelled) setLengths(null) },
    )
    return () => { cancelled = true }
  }, [])

  const loading = lengths === undefined
  const minutes = loading ? 0 : runMinutes(expected, lengths)
  const chosen = variants.find((entry) => entry.index === variant)
  const canStart = !busy && !loading && Boolean(chosen) && !chosen?.disabled
  // No room now is learnt before the start, and the only way on is a window later: it is offered right here.
  const room = useStartRoom(variant, minutes, loading ? undefined : sizeOf)
  const reservation = useReservation({ target: room.state === "busy" ? room.target : null, minutes, starts: room.state === "busy" ? room.starts : NO_STARTS, bookings, onBooked })

  // One variant leaves nothing to choose: the dialog only says what happened, in its title.
  const single = variants.length === 1
  const happened = room.state === "never" ? "exercises.start.neverTitle" : room.state === "busy" && !reservation.reserved ? "exercises.start.busyTitle" : null
  const title = t(single && happened ? happened : "ed.d.start.title")

  // The first focus is the main action (or «Close»), never a «?». It is known only once the room is answered, so the
  // dialog itself takes the focus until then.
  const content = useRef<HTMLDivElement>(null)
  const close = useRef<HTMLButtonElement>(null)
  const main = useRef<HTMLButtonElement>(null)
  const answered = !loading && room.state !== "checking"
  useEffect(() => {
    if (!answered || document.activeElement !== content.current) return
    const action = main.current
    ;(action && !action.disabled ? action : close.current)?.focus()
  }, [answered, room.state])

  return <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
    <DialogContent ref={content} className="max-w-md" aria-describedby={single ? undefined : "test-start-description"}
      onOpenAutoFocus={(event) => { event.preventDefault(); content.current?.focus() }}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        {!single && <DialogDescription id="test-start-description" className="sr-only">{t("ed.d.start.description")}</DialogDescription>}
      </DialogHeader>
      <div className="grid gap-4">
        {!single && <div className="grid">
          <FieldLabel text={t("ed.d.start.variant")} required htmlFor="test-start-variant"
            help={{ intro: t("ed.d.start.variantHelp"), default: t("ed.d.start.variantHelpNote") }} />
          <SelectMenu id="test-start-variant" value={String(variant)} disabled={busy} onChange={(next) => { setVariant(Number(next)); reservation.forget() }}
            options={variants.map((entry) => ({ value: String(entry.index), label: entry.label, disabled: entry.disabled, description: entry.disabled ? entry.reason : undefined }))} />
          {chosen?.disabled && chosen.reason && <p role="status" className="text-xs text-muted-foreground">{chosen.reason}</p>}
        </div>}
        {single && chosen?.disabled && chosen.reason && <p role="status" className="text-sm">{chosen.reason}</p>}
        {room.state === "busy" && <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
          {!reservation.reserved && <p role="status">{single ? "" : `${t("exercises.start.busyNow")} `}{reserveHint(reservation.suggested)}</p>}
          <ReservationDetails reservation={reservation} />
        </div>}
        {room.state === "never" && <p role="status" className="rounded-md border border-border bg-muted/30 p-3 text-sm">
          {t(`exercises.start.never.${room.why}`, { size: sizeText(room.why === "device" ? room.target.largestDevice : room.target.size) })}
        </p>}
      </div>
      <DialogFooter>
        <Button ref={close} type="button" variant="outline" disabled={busy || reservation.busy} onClick={onClose}>{t(reservation.reserved || room.state === "never" ? "exercises.start.close" : "ed.d.cancel")}</Button>
        {room.state === "never" ? null : room.state === "busy"
          ? <ReserveButton reservation={reservation} ref={main} />
          : <Button ref={main} type="button" disabled={!canStart} busy={busy || room.state === "checking" && !loading} busyLabel={t(busy ? "ed.d.start.busy" : "exercises.start.checking")}
            onClick={() => onStart(variant)}>{t("ed.d.start.go")}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
