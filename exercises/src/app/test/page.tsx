"use client"

import { useT } from "@/i18n/useT"
import { Suspense } from "react"
import { useSearchParams } from "next/navigation"
import { ErrorPage } from "@/components/ErrorPage"
import { ModulePlayer } from "@/components/exercises/player/ModulePlayer"
import { LoadingArea } from "@/components/ui/spinner"

function TestRoute() {
  const t = useT()
  const params = useSearchParams()
  const exercise = params.get("exercise") ?? ""
  const deploy = params.get("deploy") || null
  const version = params.get("version") || null
  const variant = params.get("variant") || null
  const minutes = Number(params.get("minutes"))
  if (!exercise || (!deploy && !(version && variant))) return <ErrorPage mode="page" status={404} title={t("ed.d.notFound")} />
  // The page swaps ?version&variant for ?deploy once the lab is created; it keeps what it opened with.
  return <ModulePlayer key={exercise} exerciseId={exercise} initial={{ deploy, version, variant, minutes: Number.isInteger(minutes) && minutes > 0 ? minutes : null, noLab: params.get("nolab") === "1" }} />
}

export default function Page() {
  const t = useT()
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
    <TestRoute />
  </Suspense>
}
