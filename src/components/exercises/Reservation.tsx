"use client"

import { useT } from "@/i18n/useT"
import { useState, type Ref } from "react"

import { createBooking, type Booking } from "@/api/exercises/testLabs"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { t } from "@/i18n/t"
import { formatBookingRange, formatBookingStart, formatClock } from "@/lib/bookingFormat"
import { BOOKING_DEFAULT_MINUTES, BOOKING_MAX_ACTIVE, BOOKING_MAX_DAYS_AHEAD } from "@/lib/bookingLimits"
import { toLocalInput } from "@/lib/bookingFormTime"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { isNoTestLabRoom, nearestFromError, withinHorizon, type TestSize } from "@/lib/noTestLabRoom"

/*
 * No free resources for a test now: the nearest free start, another one if asked, and the reservation. Shared by the
 * start dialog and the testing page.
 */

/** A start of today is just its time; another day says which. */
export const startLabel = (iso: string) => new Date(iso).toDateString() === new Date().toDateString() ? formatClock(iso) : formatBookingStart(iso)

/** «Free from 14:30», or that there is nothing within the horizon. */
export const freeFromText = (from: string | null) => from ? t("exercises.start.freeFrom", { time: startLabel(from) }) : t("exercises.start.noneSoon", { days: BOOKING_MAX_DAYS_AHEAD })

export function useReservation({ target, minutes, nearest, bookings, onBooked }: {
  target: TestSize | null
  /** The length of the reservation: the one the test is asked for. */
  minutes?: number
  /** The nearest free start within the horizon. */
  nearest: string | null
  bookings: Booking[]
  onBooked?: (booking: Booking) => void
}) {
  const t = useT()
  const [other, setOther] = useState<string | null>(null)
  const [refusedFrom, setRefusedFrom] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reserved, setReserved] = useState<Booking | null>(null)
  const [error, setError] = useState("")
  const [latest] = useState(() => new Date(Date.now() + BOOKING_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000))
  const suggested = refusedFrom ?? nearest
  const typed = other ? new Date(other) : null
  const startAt = typed && !Number.isNaN(typed.getTime()) ? typed.toISOString() : suggested

  async function reserve() {
    if (!target || !startAt) return
    setBusy(true)
    setError("")
    try {
      const booking = await createBooking({ Start: startAt, DurationMinutes: minutes || BOOKING_DEFAULT_MINUTES, Size: target.size, LargestDevice: target.largestDevice })
      setReserved(booking)
      onBooked?.(booking)
    } catch (cause) {
      if (isNoTestLabRoom(cause)) {
        const next = withinHorizon(nearestFromError(cause))
        setOther(null)
        setRefusedFrom(next)
        setError(next ? t("exercises.start.taken") : freeFromText(null))
      } else setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return {
    suggested, startAt, busy, reserved, error, bookings, other, latest,
    full: bookings.length >= BOOKING_MAX_ACTIVE,
    canReserve: Boolean(target && startAt),
    reserve,
    setOther: (value: string) => { setOther(value); setError("") },
    forget: () => { setOther(null); setRefusedFrom(null); setReserved(null); setError("") },
  }
}

export type Reservation = ReturnType<typeof useReservation>

/** What is under the «no free resources» sentence: the own windows, the limit, another time, a refusal. */
export function ReservationDetails({ reservation: r }: { reservation: Reservation }) {
  const t = useT()
  if (r.reserved) return <p role="status">{t("exercises.start.reserved", { range: formatBookingRange(r.reserved.From, r.reserved.To) })}</p>
  return <>
    {r.bookings.map((booking) => <p key={booking.ID} className="text-muted-foreground">{t("exercises.start.own", { range: formatBookingRange(booking.From, booking.To) })}</p>)}
    {r.suggested && r.full && <p className="text-muted-foreground">{t("exercises.book.limit.tooMany", { max: BOOKING_MAX_ACTIVE })}</p>}
    {r.suggested && !r.full && (r.other === null
      ? <Button type="button" variant="ghost" size="sm" className="justify-self-start px-0 text-primary" onClick={() => r.setOther(toLocalInput(r.suggested!))}>{t("exercises.start.otherTime")}</Button>
      : <DateTimePicker aria-label={t("exercises.start.otherTime")} max={r.latest} locale={t("exercises.book.locale")} value={r.other} onChange={r.setOther} />)}
    {r.error && <p role="alert" className="text-xs text-destructive">{r.error}</p>}
  </>
}

/** «Reserve at 14:30»; nothing once reserved or with no free start. */
export function ReserveButton({ reservation: r, ref }: { reservation: Reservation; ref?: Ref<HTMLButtonElement> }) {
  const t = useT()
  if (r.reserved || !r.suggested) return null
  return <Button ref={ref} type="button" disabled={r.full || !r.canReserve} busy={r.busy} busyLabel={t("exercises.start.reserving")} onClick={() => void r.reserve()}>
    {t("exercises.start.reserve", { time: startLabel(r.startAt ?? r.suggested) })}
  </Button>
}
