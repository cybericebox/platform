import type { Metadata } from "next"
import { SecondFactorRequiredScreen } from "@/components/auth/SecondFactorRequiredScreen"
import { t } from "@/i18n/t"

export const metadata: Metadata = { title: t("meta.secondFactorRequired") }

export default function SecondFactorRequiredPage() {
  return <SecondFactorRequiredScreen />
}
