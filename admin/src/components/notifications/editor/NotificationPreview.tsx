"use client"

import { NotificationPreview as SharedPreview } from "@ui/templates/preview/NotificationPreview"
import { EmailPreview, type EmailPreviewProps } from "./EmailPreview"
import { InAppPreview, type InAppPreviewProps } from "./InAppPreview"

export function NotificationPreview({ email, inApp }: { email?: EmailPreviewProps; inApp?: InAppPreviewProps }) {
  return <SharedPreview email={email && <EmailPreview {...email} fill />} inApp={inApp && ((surface) => <InAppPreview {...inApp} surface={surface} />)} />
}
