"use client"

import { useCallback, useEffect, useState } from "react"

import { listBookings, type Booking } from "@/api/exercises/testLabs"

/** The author's own booked windows that have not ended; a failed read shows none and never blocks a test. */
export function useTestBookings(enabled: boolean) {
  const [bookings, setBookings] = useState<Booking[]>([])
  const reload = useCallback(() => listBookings().then(setBookings, () => undefined), [])
  useEffect(() => { if (enabled) void reload() }, [enabled, reload])
  return { bookings, reload }
}
