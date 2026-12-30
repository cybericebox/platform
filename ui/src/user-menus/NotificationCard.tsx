"use client"

// Part of the shared user menus: the same bytes in every frontend (core.sha256.json). Change it in all five.

import type { ComponentType, ReactNode } from "react"
import { AlertTriangle, Bell, CalendarDays, CheckCircle2, CircleHelp, Info, Mail, ShieldCheck, Trophy, UserRound, XCircle, type LucideProps } from "lucide-react"

import { useHeaderText } from "@host/components/user-menus/site"
import "./user-menus.css"

const icons: Record<string, ComponentType<LucideProps>> = {
  info: Info, success: CheckCircle2, warning: AlertTriangle, error: XCircle,
  bell: Bell, mail: Mail, calendar: CalendarDays, user: UserRound,
  shield: ShieldCheck, trophy: Trophy, help: CircleHelp,
}
// Theme tokens, so every tone keeps 3:1 against the surface in both themes (WCAG 1.4.11).
const tones: Record<string, string> = {
  neutral: "var(--ib-dim)", info: "var(--ib-action)", success: "var(--ib-ok)",
  warning: "var(--ib-warn)", danger: "var(--ib-danger)",
}

export function notificationAccent(tone = "neutral", accentColor = ""): string {
  return /^#[0-9a-fA-F]{3}(?:[0-9a-fA-F]{3})?$/.test(accentColor) ? accentColor : tones[tone] ?? tones.neutral
}

export type NotificationMessageCardProps = {
  icon?: string
  tone?: string
  accentColor?: string
  title?: string
  body?: ReactNode
  timestamp?: ReactNode
  unread?: boolean
  needsAction?: boolean
  /** Answered or expired: the title steps back to the secondary text colour (no opacity, text stays readable). */
  resolved?: boolean
  actions?: ReactNode
  compact?: boolean
}

/** The platform's notification layout, shared by the inbox, the pop-ins and the editor previews. */
export function NotificationMessageCard({ icon = "bell", tone = "neutral", accentColor = "", title, body, timestamp, unread = false, needsAction = false, resolved = false, actions, compact = false }: NotificationMessageCardProps) {
  const { t, keepBrand } = useHeaderText()
  const Icon = icons[icon] ?? Bell
  return <div className={`ib-head-card${compact ? " ib-head-card--compact" : ""}${unread ? " is-unread" : ""}${resolved ? " is-resolved" : ""}`}>
    <span aria-hidden="true" className="ib-head-card__icon" style={{ color: notificationAccent(tone, accentColor) }}>
      <Icon size={compact ? 18 : 22} strokeWidth={2} />
    </span>
    <div className="ib-head-card__main">
      {title && <div className="ib-head-card__top">
        <p className="ib-head-card__title">
          {/* unread = bold title (DS: no dots) plus the word for assistive technology */}
          {unread && <span className="ib-head-sr">{t("inbox.unreadItemSr")}</span>}
          {keepBrand(title)}
        </p>
        {needsAction && <span className="ib-head-card__need">{t("inbox.needsAction")}</span>}
        {unread && <span aria-hidden="true" className="ib-head-card__new">{t("inbox.unreadItem")}</span>}
      </div>}
      {body && <div className="ib-head-card__body">{body}</div>}
      {timestamp && <div className="ib-head-card__time">{timestamp}</div>}
      {actions && <div className="ib-head-card__actions">{actions}</div>}
    </div>
  </div>
}
