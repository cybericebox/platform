import { t } from "@/i18n/t"

const KIND_KEYS: Record<string, string> = {
  smtp_auth: "admin.notif.logs.smtp.auth",
  smtp_rcpt: "admin.notif.logs.smtp.rcpt",
  smtp_rejected: "admin.notif.logs.smtp.rejected",
  smtp_connect: "admin.notif.logs.smtp.connect",
}

export type SmtpErrorView = {
  /** The line to show: a human text for a known kind, else the raw error. */
  text: string
  /** The raw error for the "Technical details" block; empty when it is already the line itself. */
  technical: string
}

/** Maps a journal error kind (+ SMTP reply code) to a human line; an unknown or empty kind keeps the raw text. */
export function smtpErrorView(kind: string | undefined, code: string | undefined, raw: string | undefined): SmtpErrorView | null {
  const rawText = raw ?? ""
  const key = kind ? KIND_KEYS[kind] : undefined
  if (kind === "smtp_other") {
    const text = code ? t("admin.notif.logs.smtp.other", { code }) : t("admin.notif.logs.smtp.otherNoCode")
    return { text, technical: rawText }
  }
  if (key) return { text: t(key), technical: rawText }
  return rawText ? { text: rawText, technical: "" } : null
}

// The platform's own reasons (ReasonCode of a journal target).
const REASONS = [
  "skipped_reserved_domain",
  "deferred_quota",
  "deferred_rate",
  "no_template",
  "event_deleted",
  "template_render_failed",
  "inline_images_too_large",
  "event_sender_invalid",
  "mail_not_configured",
  "smtp_password_unreadable",
  "smtp_destination_blocked",
]
// Their stored text adds nothing to the code (and is Ukrainian whatever the language shown).
const NO_DETAILS = new Set(["skipped_reserved_domain", "deferred_quota", "deferred_rate", "no_template", "event_deleted"])

/** The line of a journal error: the platform's reason when its code is known, else what the SMTP kind or the raw text says. */
export function deliveryErrorView(reason: string | undefined, kind: string | undefined, code: string | undefined, raw: string | undefined): SmtpErrorView | null {
  if (reason && REASONS.includes(reason)) return { text: t(`admin.notif.logs.reasonCode.${reason}`), technical: NO_DETAILS.has(reason) ? "" : raw ?? "" }
  return smtpErrorView(kind, code, raw)
}
