"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs"
import { EmailPreview, type EmailPreviewProps } from "./EmailPreview"
import { InAppPreview, type InAppPreviewProps } from "./InAppPreview"

/**
 * How a message looks, for the panel beside its fields: it takes the whole panel. A letter alone needs no tabs; with a
 * message on the site there is a tab for each look.
 */
export function NotificationPreview({ email, inApp }: { email?: EmailPreviewProps; inApp?: InAppPreviewProps }) {
  const t = useT()
  const channels = [...(email ? ["email"] : []), ...(inApp ? ["inbox", "toast"] : [])]
  const [selected, setSelected] = useState("email")
  const active = channels.includes(selected) ? selected : channels[0]
  if (!active) return null
  if (email && !inApp) return <EmailPreview {...email} fill />
  return <Tabs value={active} onValueChange={setSelected} className="flex min-h-0 min-w-0 flex-1 flex-col">
    <TabsList variant="modal" aria-label={t("admin.notif.preview.tabs")} className="shrink-0 px-4">
      {channels.map((channel) => <TabsTrigger key={channel} value={channel}>{t(`admin.notif.preview.${channel}`)}</TabsTrigger>)}
    </TabsList>
    {email && <TabsContent value="email" forceMount hidden={active !== "email"} className="!mt-0 min-h-0 flex-1 flex-col !p-0 data-[state=active]:flex"><EmailPreview {...email} fill /></TabsContent>}
    {inApp && <>
      <TabsContent value="inbox" className="!mt-0 min-h-0 flex-1 overflow-y-auto !p-4"><InAppPreview {...inApp} surface="inbox" /></TabsContent>
      <TabsContent value="toast" className="!mt-0 min-h-0 flex-1 overflow-y-auto !p-4"><InAppPreview {...inApp} surface="toast" /></TabsContent>
    </>}
  </Tabs>
}
