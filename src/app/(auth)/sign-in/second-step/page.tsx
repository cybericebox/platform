import type { Metadata } from "next"
import { SecondStepScreen } from "@/components/auth/SecondStepScreen"
import { t } from "@/i18n/t"

export const metadata: Metadata = { title: t("meta.secondStep") }

export default function SecondStepPage() {
  return <SecondStepScreen />
}
