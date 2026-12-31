"use client"
import DashboardPage from "./dashboard/page"
import { useNamedAddress } from "@/lib/useNamedAddress"

// «/» is the dashboard itself, drawn at once (no empty frame, no navigation); the address then names it.
export default function Page() {
  useNamedAddress("/dashboard/")
  return <DashboardPage />
}
