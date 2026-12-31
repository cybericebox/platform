"use client"
import { RetentionSettings } from "@/components/settings/RetentionSettings"
import { SettingsPage } from "@/components/settings/SettingsPage"

/** «Зберігання даних»: how long the platform keeps data. */
export default function Page() {
  return <SettingsPage><RetentionSettings /></SettingsPage>
}
