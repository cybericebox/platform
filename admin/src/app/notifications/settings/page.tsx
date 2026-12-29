"use client"
import { GlobalSettingsTab } from "@/components/notifications/GlobalSettingsTab"
import { SignalDefaultsSection } from "@/components/notifications/SignalDefaultsSection"
import { SettingsPage } from "@/components/settings/SettingsPage"
import { useT } from "@/i18n/useT"

const PERMS = ["notifications.settings.read"] as const

/** «Налаштування» of «Сповіщення»: which notices are sent and where. Addresses, footer and SMTP stand in the platform settings. */
export default function Page() {
  const t = useT()
  return <SettingsPage perm={PERMS}>
    <>
      <section className="flex flex-col gap-2"><h2 className="ib-form-card__title">{t("admin.notif.settings.tabPlatform")}</h2><GlobalSettingsTab /></section>
      <section className="flex flex-col gap-2"><h2 className="ib-form-card__title">{t("admin.notif.signalDefaults.title")}</h2><SignalDefaultsSection /></section>
    </>
  </SettingsPage>
}
