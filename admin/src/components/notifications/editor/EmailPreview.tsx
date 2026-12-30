"use client"

import { EmailPreview as SharedEmailPreview } from "@ui/templates/preview/EmailPreview"
import { previewEmailTemplate } from "@/api/notifications/emailTemplates"
import type { EmailBodyBlock } from "@ui/templates/editor/emailBlocks"

export { EmailHtmlFrame } from "@ui/templates/preview/EmailHtmlFrame"

export interface EmailPreviewProps {
  notificationType: string
  subject?: string
  preheader?: string
  body: EmailBodyBlock[]
  styling: Record<string, unknown>
  /** The panel around it is the frame: no frame of its own, the letter takes all the height. */
  fill?: boolean
}

/** The shared email preview, rendered by the platform. Without a notification type nothing is requested. */
export function EmailPreview({ notificationType, subject = "", preheader = "", body, styling, fill }: EmailPreviewProps) {
  const input = { NotificationType: notificationType, Subject: subject, Preheader: preheader, Body: body, Styling: styling }
  return <SharedEmailPreview fill={fill} loadKey={JSON.stringify(input)} load={notificationType ? (signal) => previewEmailTemplate(input, signal) : null} />
}
