"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { EventAdminDetail } from "@/components/events/EventAdminDetail"
import { LoadingArea } from "@/components/ui/spinner"

function Detail() {
  const params = useSearchParams()
  const id = params.get("id") ?? ""
  return <EventAdminDetail key={id} id={id} initialTab={params.get("tab")} initialReserve={params.get("reserve") === "1"} />
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Detail /></Suspense>
}
