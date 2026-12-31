"use client"
import { TaskSettings } from "@/components/settings/TaskSettings"
import { SettingsPage } from "@/components/settings/SettingsPage"

/** «Завдання»: what a task may take. */
export default function Page() {
  return <SettingsPage><TaskSettings /></SettingsPage>
}
