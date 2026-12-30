"use client"

import { EventLoading } from "@/components/event/EventLoading"
import { BusyMark } from "@/components/ui/EventButton"

/** A small activity mark: the event's logo. */
export function Spinner({ label }: { size?: "sm" | "md" | "lg" | "auto"; label?: string; className?: string }) {
  return <span role="status" aria-label={label}><BusyMark /></span>
}

export function LoadingArea({ label, message, compact = false }: { label?: string; message?: string; compact?: boolean; className?: string }) {
  return <EventLoading label={label} message={message} compact={compact} />
}
