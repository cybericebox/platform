// The group «Сповіщення» of the two panels (page standard 16.21): the same items, order, icons and names in the platform
// panel and in an event. Each site puts its own base address before `path`.
import { sectionIcons } from "../icons/sections"

export const NOTIFICATION_GROUP = { label: "ui.notif.menu", icon: sectionIcons.notifications } as const

export const NOTIFICATION_PAGES = [
  { id: "broadcasts", path: "broadcasts", label: "ui.notif.menu.broadcasts", icon: sectionIcons.broadcasts },
  { id: "banners", path: "banners", label: "ui.notif.menu.banners", icon: sectionIcons.banners },
  { id: "templates", path: "templates", label: "ui.notif.menu.templates", icon: sectionIcons.templates },
  { id: "journal", path: "journal", label: "ui.notif.menu.journal", icon: sectionIcons.sendingJournal },
  { id: "settings", path: "settings", label: "ui.notif.menu.settings", icon: sectionIcons.notificationSettings },
] as const

export type NotificationPageID = (typeof NOTIFICATION_PAGES)[number]["id"]
