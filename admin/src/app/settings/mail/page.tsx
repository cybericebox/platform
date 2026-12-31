"use client"
import { MailSettings } from "@/components/settings/MailSettings"
import { SettingsPage } from "@/components/settings/SettingsPage"

/** «Пошта»: the sender, the footer of letters and the SMTP providers. */
export default function Page() {
  return <SettingsPage><MailSettings /></SettingsPage>
}
