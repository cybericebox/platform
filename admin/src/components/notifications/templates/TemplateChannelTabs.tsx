"use client"

import { useT } from "@/i18n/useT"
import { LinkTabs } from "@/components/ui/link-tabs"
import { usePathname } from "next/navigation"

const TABS = [
  { href: "/notifications/templates/email", labelKey: "admin.notif.templates.tabEmail" },
  { href: "/notifications/templates/in-app", labelKey: "admin.notif.templates.tabInApp" },
]

/** E-mail and in-app templates are one place with two tabs: the same list, the other channel. */
export function TemplateChannelTabs() {
  const t = useT()
  const pathname = (usePathname() ?? "").replace(/\/$/, "")
  return <LinkTabs label={t("admin.notif.templates.channels")} value={pathname} tabs={TABS.map((tab) => ({ value: tab.href, href: tab.href, label: t(tab.labelKey) }))} />
}
