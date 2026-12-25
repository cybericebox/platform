"use client"
import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { AccessGate } from "@/components/access/AccessFrame"
import { GroupDetail } from "@/components/access/GroupDetail"
import { LoadingArea } from "@/components/ui/spinner"

function Content() {
  const id = useSearchParams().get("id") ?? ""
  return <AccessGate any={["groups.manage"]}><GroupDetail key={id} groupID={id} /></AccessGate>
}

export default function Page() {
  const t = useT()
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <Content />
    </Suspense>
  )
}
