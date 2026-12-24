"use client"

import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"

import { getExerciseCapabilities } from "@/api/exercises/capabilities"
import { getRoom } from "@/api/exercises/testLabs"
import type { NormalizedVariant, VersionResources } from "@/api/exercises/versions"
import { LoadError } from "@/components/ui/load-error"
import { nearestFromError, variantBookingSize, withinHorizon, type TestSize } from "@/lib/noTestLabRoom"
import { freeFromText, ReservationDetails, ReserveButton, useReservation } from "./Reservation"
import { useTestBookings } from "./useTestBookings"

/**
 * The test deploy was refused with 409 72509: no free resources now (taken between the start dialog and the start).
 * The same offer as in the dialog; the nearest window comes from the error, else from GET /test-labs/room.
 */
export function NoRoomPanel({ error, variant, resources, minutes, onRetry, className }: {
  error: unknown
  variant: NormalizedVariant
  resources: VersionResources | null
  /** The length the test was asked for. */
  minutes?: number
  onRetry: () => void
  className?: string
}) {
  const t = useT()
  const [target, setTarget] = useState<TestSize | null>(null)
  const [nearest, setNearest] = useState<string | null>(() => withinHorizon(nearestFromError(error)))
  const { bookings, reload } = useTestBookings(true)
  const reservation = useReservation({ target, minutes, nearest, bookings, onBooked: () => void reload() })

  useEffect(() => {
    let cancelled = false
    void getExerciseCapabilities().then((caps) => {
      if (cancelled) return
      const sized = variantBookingSize(variant, resources, caps.Resources)
      setTarget(sized)
      if (nearestFromError(error)) return
      void getRoom(sized.size, sized.largestDevice, minutes).then((room) => { if (!cancelled) setNearest(withinHorizon(room.NearestFrom)) }, () => undefined)
    }, () => undefined)
    return () => { cancelled = true }
  }, [error, variant, resources, minutes])

  return <LoadError className={className} message={t("exercises.start.busyNow")} help={freeFromText(reservation.suggested)} onRetry={onRetry}
    details={<div className="grid justify-items-center gap-2 text-sm"><ReservationDetails reservation={reservation} /></div>}
    actions={<ReserveButton reservation={reservation} />} />
}
