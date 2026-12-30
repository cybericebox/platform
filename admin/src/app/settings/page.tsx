"use client"
import { MailSettings } from "@/components/settings/MailSettings"
import { RetentionSettings } from "@/components/settings/RetentionSettings"
import { SettingsPage } from "@/components/settings/SettingsPage"
import { TaskSettings } from "@/components/settings/TaskSettings"
import { useT } from "@/i18n/useT"

/** The settings of the platform: one page, one section for each matter. */
export default function Page() {
  const t = useT()
  const section = (key: string, cards: React.ReactNode) => <section className="flex flex-col gap-3" aria-label={t(key)}><h2 className="ib-form-section">{t(key)}</h2>{cards}</section>
  return <SettingsPage>
    {section("admin.settings.tab.mail", <MailSettings />)}
    {section("admin.settings.tab.tasks", <TaskSettings />)}
    {section("admin.settings.tab.dataRetention", <RetentionSettings />)}
  </SettingsPage>
}
