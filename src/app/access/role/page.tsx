"use client"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { AccessGate } from "@/components/access/AccessFrame"
import { RoleEditor } from "@/components/access/RoleEditor"
import { LoadingArea } from "@/components/ui/spinner"
import { t } from "@/i18n/t"

function Content() {
  const params = useSearchParams()
  const copy = params.get("copy")
  const mode = copy ? "copy" : params.get("new") ? "new" : "edit"
  return <AccessGate any={["roles.view"]}><RoleEditor mode={mode} roleKey={copy ?? params.get("key") ?? ""} /></AccessGate>
}

export default function Page() {
  return (
    <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
      <Content />
    </Suspense>
  )
}
