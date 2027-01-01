"use client"
import { unglue } from "@ui/i18n/shortWords"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { TableWrap } from "@ui/table/DsTable"
import { EmptyState } from "@/components/ui/empty-state"
import { LoadError } from "@/components/ui/load-error"
import { SearchInput } from "@ui/table/search-input"
import { LoadingArea } from "@/components/ui/spinner"
import { listBroadcastTemplates } from "@/api/notifications/broadcastTemplates"
import { cn } from "@/utils/cn"
import { loadBroadcastTemplates, savedBroadcastTemplates, type BroadcastTemplate } from "./broadcastTemplates"

type Listed = BroadcastTemplate & { group: "saved" | "signals" }

/**
 * What a broadcast starts from: nothing, or a template that has a text for every chosen channel. The person's own
 * templates come first, then the published ones of the notifications. The template itself does not change.
 */
export function TemplateList({ channels, value, onPick }: { channels: { email: boolean; inApp: boolean }; value: string; onPick: (template: BroadcastTemplate | null) => void }) {
  const t = useT()
  const [templates, setTemplates] = useState<Listed[] | null>(null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [attempt, setAttempt] = useState(0)
  const [search, setSearch] = useState("")

  useEffect(() => {
    let active = true
    // Who sends broadcasts may have no right to see the templates: then a broadcast just starts empty.
    const seen = <T,>(list: Promise<T[]>) => list.catch((cause) => { if ((cause as { status?: number } | null)?.status === 403) return []; throw cause })
    Promise.all([seen(listBroadcastTemplates()), seen(loadBroadcastTemplates())]).then(
      ([saved, signals]) => { if (active) { setTemplates([...savedBroadcastTemplates(saved).map((x) => ({ ...x, group: "saved" as const })), ...signals.map((x) => ({ ...x, group: "signals" as const }))]); setError(null) } },
      (cause) => { if (active) setError({ cause }) },
    )
    return () => { active = false }
  }, [attempt])

  const needle = search.trim().toLocaleLowerCase()
  const fitting = (templates ?? []).filter((template) => (!channels.email || template.email) && (!channels.inApp || template.inApp))
  const shown = fitting.filter((template) => unglue(template.label).toLocaleLowerCase().includes(needle))
  const row = (key: string, label: string, template: BroadcastTemplate | null) => <li key={key}>
    <button type="button" role="radio" aria-checked={value === key} onClick={() => onPick(template)}
      className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-accent focus-visible:bg-accent focus-visible:outline-none">
      <span aria-hidden="true" className={cn("h-2 w-2 shrink-0 rounded-full", value === key && "bg-[var(--ib-action)]")} />{label}
    </button>
  </li>

  return <TableWrap fill label={t("ui.notif.broadcast.template.start")} rows={6} toolbar={<SearchInput value={search} onChange={setSearch} label={t("ui.notif.broadcast.template.search")} />}
    footer={<span className="text-sm text-muted-foreground">{t("ui.table.totalCount", { total: shown.length })}</span>}>
    {error ? <LoadError className="h-full" message={t("ui.notif.broadcast.template.loadError")} error={error.cause} onRetry={() => { setError(null); setAttempt((n) => n + 1) }} />
      : !templates ? <LoadingArea className="h-full" label={t("admin.loading")} />
      : <div role="radiogroup" aria-label={t("ui.notif.broadcast.template.start")} className="divide-y divide-border">
        {!needle && <ul className="py-1">{row("", t("ui.notif.broadcast.template.blank"), null)}</ul>}
        {(["saved", "signals"] as const).map((group) => {
          const items = shown.filter((template) => template.group === group)
          return items.length > 0 && <section key={group} aria-label={t(`ui.notif.broadcast.template.group.${group}`)} className="py-2">
            <h3 className="px-4 pb-1 text-xs font-semibold text-muted-foreground">{t(`ui.notif.broadcast.template.group.${group}`)}</h3>
            <ul>{items.map((template) => row(template.type, template.label, template))}</ul>
          </section>
        })}
        {shown.length === 0 && <EmptyState className="min-h-48" picture="search" message={t(needle ? "ui.table.nothingFound" : "ui.notif.broadcast.template.noneForChannels")} />}
      </div>}
  </TableWrap>
}
