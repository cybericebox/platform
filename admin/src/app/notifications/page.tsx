"use client"
import LogsPage from "./journal/page"
import { useNamedAddress } from "@/lib/useNamedAddress"

// «/notifications» is the delivery log itself, drawn at once (no empty frame, no navigation); the address then names it.
export default function Page() {
  useNamedAddress("/notifications/journal/")
  return <LogsPage />
}
