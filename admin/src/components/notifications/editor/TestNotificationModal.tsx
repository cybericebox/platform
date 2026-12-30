"use client"

import { useT } from "@/i18n/useT"
import { TestSendDialog } from "@ui/templates/test/TestSendDialog"
import { sendTestNotification } from "@/api/notifications/test"
import { useNotificationTypes } from "@/components/notifications/templateTypes"
import { errorOr } from "@/i18n/apiError"
import { notifChannelLabel, notifTypeLabel } from "@/utils/notifType"
import { toast } from "@/components/ui/toast"

export type TestNotificationModalProps = {
  open: boolean
  onClose: () => void
  notificationType: string
  /** Override the candidate channel set. Defaults to the type's own Channels. */
  channels?: string[]
  /** Pin the test to a specific template ID (forwarded as TemplateID). */
  templateId?: string
}

// The platform's test send over the shared dialog: one request with the chosen channels.
export function TestNotificationModal({ open, onClose, notificationType, channels, templateId }: TestNotificationModalProps) {
  const t = useT()
  const types = useNotificationTypes()
  const matched = types.find((type) => type.Type === notificationType)
  if (!open) return null

  return <TestSendDialog
    key={`${notificationType}:${matched ? "ready" : "pending"}`}
    title={`${notifTypeLabel(notificationType)} ${t("admin.notif.test.title")}`}
    variables={matched?.Variables ?? []}
    channels={(channels ?? matched?.Channels ?? []).map((value) => ({ value, label: notifChannelLabel(value) }))}
    onClose={onClose}
    errorText={(failure) => errorOr(failure, t("admin.notif.test.error"))}
    onSend={async (values, chosen) => {
      await sendTestNotification({ Type: notificationType, Channels: chosen, Variables: values, ...(templateId ? { TemplateID: templateId } : {}) })
      if (!chosen.includes("in_app")) { toast.success(t("admin.notif.test.sent")); return }
      window.dispatchEvent(new Event("cybericebox:inbox-updated"))
      // A site message is in «Вхідні» at once: say so and open it from here.
      toast.success(t(chosen.length > 1 ? "admin.notif.test.sentBoth" : "admin.notif.test.sentInbox"), { action: { label: t("admin.notif.test.openInbox"), onClick: () => { window.dispatchEvent(new Event("cybericebox:inbox-open", { cancelable: true })) } } })
    }}
  />
}
