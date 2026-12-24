import { Suspense } from "react"
import type { Metadata } from "next"
import { AssistantScreen } from "@/components/assistant/AssistantScreen"
import { LoadingArea } from "@/components/ui/spinner"
import { t } from "@/i18n/t"

export function generateMetadata(): Metadata {
  return { title: t("exercises.assistant.meta") }
}

export default function Page() {
  return <Suspense fallback={<LoadingArea className="h-full" label={t("admin.loading")} />}>
    <AssistantScreen />
  </Suspense>
}
