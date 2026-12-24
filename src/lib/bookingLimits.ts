/**
 * bookingLimits.ts — the limits of a test lab reservation; the server enforces the same.
 */
/** A reservation starts today or tomorrow: it is for a test «now», not for a plan. */
export const BOOKING_MAX_DAYS_AHEAD = 2
export const BOOKING_MAX_ACTIVE = 3
/** The length of a reservation when the test names none (2 hours). */
export const BOOKING_DEFAULT_MINUTES = 120
