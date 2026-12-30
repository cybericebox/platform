"use client"

import { useState, type ReactNode } from "react"
import * as Tabs from "@radix-ui/react-tabs"
import { Expand } from "lucide-react"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { Dialog, DialogContent, DialogTitle } from "@ui/controls/dialog"
import { HoverTooltip } from "@ui/controls/hover-tooltip"

type Channel = "email" | "inbox" | "toast"

/**
 * How a message looks, for the panel beside its fields: it takes the whole panel. A letter alone needs no tabs; with a
 * message on the site there is a tab for each look, and the message on the site can be opened larger (the letter has
 * its own larger view).
 */
export function NotificationPreview({ email, inApp }: { email?: ReactNode; inApp?: (surface: "inbox" | "toast") => ReactNode }) {
  const t = useT()
  const channels: Channel[] = [...(email ? ["email" as const] : []), ...(inApp ? ["inbox" as const, "toast" as const] : [])]
  const [selected, setSelected] = useState<Channel>("email")
  const [expanded, setExpanded] = useState(false)
  const active = channels.includes(selected) ? selected : channels[0]
  if (!active) return null
  if (email && !inApp) return <>{email}</>
  return <Tabs.Root value={active} onValueChange={(next) => setSelected(next as Channel)} className="flex min-h-0 min-w-0 flex-1 flex-col">
    <div className="flex shrink-0 flex-wrap items-center gap-2 border-b border-(--ib-line) px-4">
      <Tabs.List aria-label={t("ui.tpl.preview.tabs")} className="flex min-w-0 flex-1 flex-wrap gap-4">
        {channels.map((channel) => <Tabs.Trigger key={channel} value={channel}
          className="-mb-px border-b-2 border-transparent py-2 text-sm font-medium text-(--ib-dim) hover:text-(--ib-ink) focus-visible:outline-2 focus-visible:outline-(--ib-action) data-[state=active]:border-(--ib-action) data-[state=active]:text-(--ib-ink)">
          {t(`ui.tpl.preview.${channel}`)}
        </Tabs.Trigger>)}
      </Tabs.List>
      {active !== "email" && <HoverTooltip text={t("ui.tpl.preview.expand")}><Button type="button" variant="ghost" size="icon" aria-label={t("ui.tpl.preview.expand")} onClick={() => setExpanded(true)}><Expand className="h-4 w-4" aria-hidden /></Button></HoverTooltip>}
    </div>
    {email && <Tabs.Content value="email" forceMount hidden={active !== "email"} className="min-h-0 flex-1 flex-col data-[state=active]:flex">{email}</Tabs.Content>}
    {inApp && (["inbox", "toast"] as const).map((surface) => <Tabs.Content key={surface} value={surface} className="min-h-0 flex-1 overflow-y-auto p-4">{inApp(surface)}</Tabs.Content>)}
    {inApp && active !== "email" && <Dialog open={expanded} onOpenChange={setExpanded}>
      <DialogContent className="max-w-3xl" aria-describedby={undefined}>
        <DialogTitle>{t(`ui.tpl.preview.${active}`)}</DialogTitle>
        {inApp(active)}
      </DialogContent>
    </Dialog>}
  </Tabs.Root>
}
