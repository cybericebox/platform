"use client"
import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { AccessGate } from "@/components/access/AccessFrame"
import { RoleEditor } from "@/components/access/RoleEditor"
import { LoadingArea } from "@/components/ui/spinner"

function Content() {
  const key = useSearchParams().get("key") ?? ""
  return <AccessGate any={["roles.view"]}><RoleEditor key={key} roleKey={key} /></AccessGate>
}

export default function Page() {
  const t = useT()
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <Content />
    </Suspense>
  )
}
