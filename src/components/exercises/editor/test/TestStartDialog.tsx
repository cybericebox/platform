"use client"

import { useCallback, useEffect, useState } from "react"

import { getTestRunLengths, type TestRunLengths } from "@/api/exercises/deploy"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { LoadError } from "@/components/ui/load-error"
import { SelectMenu } from "@/components/ui/select-menu"
import { LoadingArea } from "@/components/ui/spinner"
import { t } from "@/i18n/t"
import { createBooking, type Booking } from "@/api/exercises/testLabs"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { BOOKING_DEFAULT_MINUTES, BOOKING_MAX_ACTIVE, BOOKING_OFFER_DAYS } from "@/lib/bookingLimits"
import { formatBookingRange, formatBookingStart, formatClock } from "@/lib/bookingFormat"
import { toLocalInput } from "@/lib/bookingFormTime"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { isNoTestLabRoom, nearestFromError } from "@/lib/noTestLabRoom"
import { durationLabel } from "@/lib/durations"
import { useStartRoom, withinHorizon, type SizeOf } from "./useStartRoom"
import type { TestVariantOption } from "../../ExerciseHeader"

/** A start of today is just its time; another day says which. */
const startLabel = (iso: string) => new Date(iso).toDateString() === new Date().toDateString() ? formatClock(iso) : formatBookingStart(iso)

export type TestStartDialogProps = {
  /** The variants with the reason when one cannot be started. */
  variants: TestVariantOption[]
  /** The variant open in the editor: offered first. */
  current?: number
  busy: boolean
  /** Starts the test of a variant for a length in minutes; the page checks the draft first. */
  onStart: (variantIndex: number, leaseMinutes?: number) => void
  onClose: () => void
  /** What a variant's test takes; without it the room is not asked beforehand. Keep the function stable. */
  sizeOf?: SizeOf
  /** The author's own booked windows. */
  bookings?: Booking[]
  onBooked?: () => void
}

/** The length offered first: the server's default when it is one of the choices, else 1 h, else the shortest. */
export function initialLength(lengths: TestRunLengths): number {
  const allowed = lengths.AllowedMinutes
  if (allowed.includes(lengths.DefaultMinutes)) return lengths.DefaultMinutes
  if (allowed.includes(60)) return 60
  return allowed[0] ?? lengths.DefaultMinutes
}

type Lengths = { state: "loading" } | { state: "error"; cause: unknown } | { state: "ready"; lengths: TestRunLengths }

/**
 * The start of a test lab: the variant (one of many: the dot mark) and how long the lab lives. “Test” opens this only
 * when no lab of the exercise is running; a running one opens its test view directly.
 */
export function TestStartDialog({ variants, current, busy, onStart, onClose, sizeOf, bookings = [], onBooked }: TestStartDialogProps) {
  const offered = variants.find((variant) => variant.index === current && !variant.disabled) ?? variants.find((variant) => !variant.disabled) ?? variants[0]
  const [variant, setVariant] = useState(offered?.index ?? 0)
  const [minutes, setMinutes] = useState(0)
  const [attempt, setAttempt] = useState(0)
  // The answer belongs to the attempt that asked: a new attempt reads as loading until its own answer arrives.
  const [answer, setAnswer] = useState<{ attempt: number; load: Lengths } | null>(null)
  const load: Lengths = answer?.attempt === attempt ? answer.load : { state: "loading" }

  useEffect(() => {
    let cancelled = false
    getTestRunLengths().then(
      (lengths) => { if (cancelled) return; setMinutes(initialLength(lengths)); setAnswer({ attempt, load: { state: "ready", lengths } }) },
      (cause) => { if (!cancelled) setAnswer({ attempt, load: { state: "error", cause } }) },
    )
    return () => { cancelled = true }
  }, [attempt])

  const retry = useCallback(() => setAttempt((n) => n + 1), [])
  const chosen = variants.find((entry) => entry.index === variant)
  // Without a list of lengths the server's default applies, so a failed read never blocks the start.
  const lengths = load.state === "ready" ? load.lengths : null
  const canStart = !busy && load.state !== "loading" && Boolean(chosen) && !chosen?.disabled
  const title = t("ed.d.start.title")

  // No room now is learnt before the start, and the only way on is a window later: it is offered right here.
  const room = useStartRoom(variant, minutes, load.state === "loading" ? undefined : sizeOf)
  const [other, setOther] = useState<string | null>(null)
  const [refusedFrom, setRefusedFrom] = useState<string | null>(null)
  const [reserving, setReserving] = useState(false)
  const [reserved, setReserved] = useState<Booking | null>(null)
  const [reserveError, setReserveError] = useState("")
  const suggested = refusedFrom ?? (room.state === "busy" ? room.from : null)
  const otherIso = other && !Number.isNaN(new Date(other).getTime()) ? new Date(other).toISOString() : null
  const startAt = otherIso ?? suggested
  const full = bookings.length >= BOOKING_MAX_ACTIVE
  const [latest] = useState(() => new Date(Date.now() + BOOKING_OFFER_DAYS * 24 * 60 * 60 * 1000))
  const forget = () => { setOther(null); setRefusedFrom(null); setReserved(null); setReserveError("") }

  async function reserve() {
    if (room.state !== "busy" || !startAt) return
    setReserving(true)
    setReserveError("")
    try {
      setReserved(await createBooking({ Start: startAt, DurationMinutes: minutes || BOOKING_DEFAULT_MINUTES, Size: room.target.size, LargestDevice: room.target.largestDevice }))
      onBooked?.()
    } catch (cause) {
      if (isNoTestLabRoom(cause)) {
        const next = withinHorizon(nearestFromError(cause))
        setOther(null)
        setRefusedFrom(next)
        setReserveError(next ? t("exercises.start.taken") : t("exercises.start.noneSoon", { days: BOOKING_OFFER_DAYS }))
      } else setReserveError(exerciseErrorMessage(cause))
    } finally {
      setReserving(false)
    }
  }

  return <Dialog open onOpenChange={(next) => { if (!next && !busy) onClose() }}>
    <DialogContent className="max-w-md" aria-describedby="test-start-description">
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription id="test-start-description" className="sr-only">{t("ed.d.start.description")}</DialogDescription>
      </DialogHeader>
      <div className="grid gap-4">
        <div className="grid gap-1.5">
          <FieldLabel text={t("ed.d.start.variant")} required htmlFor="test-start-variant"
            help={{ intro: t("ed.d.start.variantHelp"), default: t("ed.d.start.variantHelpNote") }} />
          <SelectMenu id="test-start-variant" value={String(variant)} disabled={busy} onChange={(next) => { setVariant(Number(next)); forget() }}
            options={variants.map((entry) => ({ value: String(entry.index), label: entry.label, disabled: entry.disabled, description: entry.disabled ? entry.reason : undefined }))} />
          {chosen?.disabled && chosen.reason && <p role="status" className="text-xs text-muted-foreground">{chosen.reason}</p>}
        </div>
        {load.state === "loading" && <LoadingArea compact className="min-h-[4.5rem]" label={t("admin.loading")} />}
        {load.state === "error" && <LoadError compact message={t("ed.d.start.lengthsFailed")} help={t("ed.d.start.lengthsFailedHelp")} error={load.cause} onRetry={retry} />}
        {lengths && lengths.AllowedMinutes.length > 0 && <div className="grid gap-1.5">
          <FieldLabel text={t("ed.d.start.length")} required htmlFor="test-start-length"
            help={{ intro: t("ed.d.start.lengthHelp"), default: t("ed.d.start.lengthHelpNote") }} />
          <SelectMenu id="test-start-length" value={String(minutes)} disabled={busy} onChange={(next) => { setMinutes(Number(next)); forget() }}
            options={lengths.AllowedMinutes.map((m) => ({ value: String(m), label: durationLabel(m) }))} />
        </div>}
        {room.state === "busy" && <div className="grid gap-2 rounded-md border border-border bg-muted/30 p-3 text-sm">
          {reserved ? <p role="status">{t("exercises.start.reserved", { range: formatBookingRange(reserved.From, reserved.To) })}</p> : <>
            <p role="status">{t("exercises.start.busyNow")} {suggested ? t("exercises.start.freeFrom", { time: startLabel(suggested) }) : t("exercises.start.noneSoon", { days: BOOKING_OFFER_DAYS })}</p>
            {bookings.map((booking) => <p key={booking.ID} className="text-muted-foreground">{t("exercises.start.own", { range: formatBookingRange(booking.From, booking.To) })}</p>)}
            {suggested && full && <p className="text-muted-foreground">{t("exercises.book.limit.tooMany", { max: BOOKING_MAX_ACTIVE })}</p>}
            {suggested && !full && (other === null
              ? <Button type="button" variant="ghost" size="sm" className="justify-self-start px-0 text-primary" onClick={() => setOther(toLocalInput(suggested))}>{t("exercises.start.otherTime")}</Button>
              : <DateTimePicker aria-label={t("exercises.start.otherTime")} max={latest} locale={t("exercises.book.locale")} value={other} onChange={(value) => { setOther(value); setReserveError("") }} />)}
            {reserveError && <p role="alert" className="text-xs text-destructive">{reserveError}</p>}
          </>}
        </div>}
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" disabled={busy || reserving} onClick={onClose}>{t(reserved ? "exercises.start.close" : "ed.d.cancel")}</Button>
        {room.state === "busy"
          ? !reserved && suggested && <Button type="button" disabled={full || !startAt} busy={reserving} busyLabel={t("exercises.start.reserving")} onClick={() => void reserve()}>{t("exercises.start.reserve", { time: startLabel(startAt ?? suggested) })}</Button>
          : <Button type="button" disabled={!canStart} busy={busy || room.state === "checking" && load.state !== "loading"} busyLabel={t(busy ? "ed.d.start.busy" : "exercises.start.checking")}
            onClick={() => onStart(variant, lengths && minutes > 0 ? minutes : undefined)}>{t("ed.d.start.go")}</Button>}
      </DialogFooter>
    </DialogContent>
  </Dialog>
}
