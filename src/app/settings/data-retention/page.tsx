"use client"
import { useT } from "@/i18n/useT"
import { LimitSettingsCard } from "@/components/settings/LimitSettingsCard"
import { SettingsPage } from "@/components/settings/SettingsPage"
import type { Unit } from "@/lib/limitUnits"

const LONG: Unit[] = ["days", "years"]
const SHORT: Unit[] = ["hours", "days"]

const GROUPS = [
  { titleKey: "admin.limits.group.accounts", keys: ["PendingAccount", "InactiveAccount", "InactivityGrace", "ExpiredInvitation"] },
  { titleKey: "admin.limits.group.sessions", keys: ["SessionAfterExpiry"] },
  { titleKey: "admin.limits.group.mail", keys: ["DeliveryLog", "SignalHistory"] },
  { titleKey: "admin.limits.group.events", keys: ["FormAnswersAfterEventEnd", "EventAnalyticsAfterEnd", "LabTelemetry", "LabTelemetryParticipants"] },
  { titleKey: "admin.limits.group.files", keys: ["UnusedAnswerFile"] },
]
const UNITS: Record<string, Unit[]> = Object.fromEntries(GROUPS.flatMap((group) => group.keys).map((key) => [key, key === "UnusedAnswerFile" ? SHORT : LONG]))
const labelKey = (key: string) => `admin.limits.field.${key}`

export default function Page() {
  const t = useT()
  return (
    <SettingsPage>
        <LimitSettingsCard card="retention" title={t("admin.limits.card.retention.title")} description={t("admin.limits.card.retention.description")}
          groups={GROUPS} units={UNITS} labelKey={labelKey} />
    </SettingsPage>
  )
}
