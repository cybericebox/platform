"use client"

import { useT } from "@/i18n/useT"
import { useState, type Ref } from "react"

import { createBooking, getRoom, type Booking } from "@/api/exercises/testLabs"
import { Button } from "@/components/ui/button"
import { DateTimePicker } from "@/components/ui/date-time-picker"
import { t } from "@/i18n/t"
import { formatBookingRange, formatBookingStart, formatClock } from "@/lib/bookingFormat"
import { BOOKING_DEFAULT_MINUTES, BOOKING_MAX_ACTIVE, BOOKING_MAX_DAYS_AHEAD } from "@/lib/bookingLimits"
import { dayOf, offeredStarts } from "@/lib/bookingStarts"
import { SelectMenu } from "@ui/controls/select-menu"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { isNoTestLabRoom, type TestSize } from "@/lib/noTestLabRoom"

/*
 * No free resources for a test now: a reservation at the nearest free half hour, or at another one if asked. No moment
 * is named beside the reservation itself.
 */

/** A start of today is just its time; another day says which. It stands inside a sentence, so «tomorrow» is not capital. */
export const startLabel = (iso: string) => {
  if (new Date(iso).toDateString() === new Date().toDateString()) return formatClock(iso)
  const label = formatBookingStart(iso)
  return label.charAt(0).toLowerCase() + label.slice(1)
}

/** What to say under «no free resources»: that a time can be reserved, or that the near days have none. No moment is named. */
export const reserveHint = (start: string | null) => start ? t("exercises.start.canReserve") : t("exercises.start.noneSoon", { days: BOOKING_MAX_DAYS_AHEAD })

export function useReservation({ target, minutes, starts, bookings, onBooked }: {
  target: TestSize | null
  /** The length of the reservation: the one the test is asked for. */
  minutes?: number
  /** The free quarter hours the server listed. */
  starts: readonly string[]
  bookings: Booking[]
  onBooked?: (booking: Booking) => void
}) {
  const t = useT()
  /** Set while another time is chosen: the day of the date field and the start picked in its list ("" none yet). */
  const [other, setOther] = useState<{ day: string; start: string } | null>(null)
  /** The list asked again after a time turned out taken. */
  const [asked, setAsked] = useState<readonly string[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [reserved, setReserved] = useState<Booking | null>(null)
  const [error, setError] = useState("")
  const [now] = useState(() => Date.now())
  const offered = offeredStarts(asked ?? starts, now)
  const suggested = offered[0] ?? null
  const dayStarts = other ? offered.filter((start) => dayOf(start) === other.day) : []
  const startAt = other ? (dayStarts.includes(other.start) ? other.start : dayStarts[0] ?? null) : suggested

  async function reserve() {
    if (!target || !startAt) return
    setBusy(true)
    setError("")
    const length = minutes || BOOKING_DEFAULT_MINUTES
    try {
      const booking = await createBooking({ Start: startAt, DurationMinutes: length, Size: target.size, LargestDevice: target.largestDevice })
      setReserved(booking)
      onBooked?.(booking)
    } catch (cause) {
      if (isNoTestLabRoom(cause)) {
        const room = await getRoom(target.size, target.largestDevice, length).catch(() => null)
        setOther(null)
        setAsked((room?.Starts ?? []).filter((start) => start !== startAt))
        setError(t("exercises.start.taken"))
      } else setError(exerciseErrorMessage(cause))
    } finally {
      setBusy(false)
    }
  }

  return {
    suggested, startAt, dayStarts, busy, reserved, error, bookings, other,
    full: bookings.length >= BOOKING_MAX_ACTIVE,
    canReserve: Boolean(target && startAt),
    reserve,
    chooseOther: () => { if (suggested) setOther({ day: dayOf(suggested), start: suggested }) },
    setDay: (day: string) => { setOther({ day, start: "" }); setError("") },
    setStart: (start: string) => { setOther((current) => current && { ...current, start }); setError("") },
    forget: () => { setOther(null); setAsked(null); setReserved(null); setError("") },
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
      ? <Button type="button" variant="ghost" className="justify-self-start px-0 text-primary" onClick={r.chooseOther}>{t("exercises.start.otherTime")}</Button>
      : <OtherTime reservation={r} />)}
    {r.error && <p role="alert" className="text-xs text-destructive">{r.error}</p>}
  </>
}

/** Another time: the day, then one of its free half hours. */
function OtherTime({ reservation: r }: { reservation: Reservation }) {
  const t = useT()
  const [today] = useState(() => new Date())
  const last = new Date(today.getTime() + BOOKING_MAX_DAYS_AHEAD * 24 * 60 * 60 * 1000)
  if (!r.other) return null
  return <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_8rem]">
    <DateTimePicker dateOnly aria-label={t("exercises.start.day")} min={today} max={last} locale={t("exercises.book.locale")} value={r.other.day} onChange={r.setDay} />
    {r.startAt
      ? <SelectMenu ariaLabel={t("exercises.start.time")} value={r.startAt} onChange={r.setStart} options={r.dayStarts.map((start) => ({ value: start, label: formatClock(start) }))} />
      : <p role="status" className="text-muted-foreground sm:col-span-2">{t("exercises.start.noneThatDay")}</p>}
  </div>
}

/** «Reserve at 14:30»; nothing once reserved or with no free start. */
export function ReserveButton({ reservation: r, ref }: { reservation: Reservation; ref?: Ref<HTMLButtonElement> }) {
  const t = useT()
  if (r.reserved || !r.suggested) return null
  return <Button ref={ref} type="button" disabled={r.full || !r.canReserve} busy={r.busy} busyLabel={t("exercises.start.reserving")} onClick={() => void r.reserve()}>
    {r.startAt ? t("exercises.start.reserve", { time: startLabel(r.startAt) }) : t("exercises.start.reservePlain")}
  </Button>
}
