"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ElevationDetail } from "@/components/elevations/ElevationDetail"
import { ChangeDetail } from "@/components/requests/ChangeDetail"
import { LoadingArea } from "@/components/ui/spinner"

function Detail() {
  const params = useSearchParams()
  const id = params.get("id") ?? ""
  // An address without a kind is a request for bigger machines: the older links and notices.
  return params.get("kind") === "reservation_change" ? <ChangeDetail key={id} id={id} /> : <ElevationDetail key={id} id={id} />
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}><Detail /></Suspense>
}
