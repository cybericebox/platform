"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ExercisePage } from "@/components/exercises/ExercisePage"
import { ErrorPage } from "@/components/ErrorPage"
import { LoadingArea } from "@/components/ui/spinner"

function DetailRoute() {
  const t = useT()
  const params = useSearchParams()
  const id = params.get("id") ?? ""
  const version = params.get("version") || null
  if (!id) return <ErrorPage mode="block" status={404} title={t("admin.exDetail.notFound")} />
  // A new id/version is a new page state: remount instead of syncing every hook.
  return <ExercisePage key={`${id}:${version ?? ""}`} exerciseId={id} versionId={version} testVariant={params.get("test")} />
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
    <DetailRoute />
  </Suspense>
}

