// The icons of the sections that more than one site has (page standard 16.14): the menus of the platform panel, the
// event panel and the catalogue take them from here, so one section looks the same everywhere.
import { Bell, ChartNoAxesCombined, FileType, History, MailCheck, Megaphone, Send, Server, ShieldUser, UsersRound } from "lucide-react"
import { MailCog } from "./mail-cog"

export const sectionIcons = {
  notifications: Bell,
  broadcasts: Send,
  banners: Megaphone,
  templates: FileType,
  sendingJournal: MailCheck,
  notificationSettings: MailCog,
  actionJournal: History,
  staff: ShieldUser,
  people: UsersRound,
  labs: Server,
  analytics: ChartNoAxesCombined,
} as const
