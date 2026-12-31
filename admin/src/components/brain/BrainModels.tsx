"use client"

import { useCallback, useEffect, useState } from "react"
import { getBrainInference, removeBrainRole, resetBrainInference, type BrainInference, type BrainRoleInfo } from "@/api/brain"
import { AnalyticsBlock } from "@/components/analytics/AnalyticsBlock"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { ModelDialog } from "./ModelDialog"
import { grouped, localized, roleName, unsetLine } from "./roles"

/** The address as a row shows it: the host is what tells servers apart. */
function host(address: string) {
  try { return new URL(address).host } catch { return address }
}

const PROTOCOLS = { openai: "OpenAI", anthropic: "Anthropic" } as const

type Row = { role: string | null; name: string; help: string | null; server: string; key: boolean; model: string; unset: string; idle: boolean }

/** The models of Cyber Brain: the main one and one row per role the server lists, however many. Hidden when the brain has no such setting. */
export function BrainModels() {
  const t = useT()
  const [data, setData] = useCachedState<BrainInference | null>("brain-models", null)
  const [error, setError] = useState<{ cause: unknown } | null>(null)
  const [editing, setEditing] = useState<{ role: string | null; taken: number } | null>(null)
  const [asking, setAsking] = useState<{ kind: "reset" } | { kind: "remove"; role: string } | null>(null)
  const [askBusy, setAskBusy] = useState(false)
  const [askError, setAskError] = useState("")
  const load = useCallback(async () => {
    try { setData(await getBrainInference()); setError(null) } catch (cause) { setError({ cause }) }
  }, [setData])
  useEffect(() => { queueMicrotask(() => void load()) }, [load])

  async function confirm() {
    if (!data || !asking) return
    setAskBusy(true)
    setAskError("")
    try {
      setData(await (asking.kind === "reset" ? resetBrainInference(data.Revision) : removeBrainRole(asking.role, data.Revision)))
      toast.success(asking.kind === "reset" ? t("admin.brain.models.reset.done") : t("admin.brain.models.removed", { name: nameOf(asking.role) }))
      setAsking(null)
      setEditing(null)
    } catch (err) { setAskError(localizedError(err)); void load() } finally { setAskBusy(false) }
  }

  if (data && !data.Supported) return null
  const list = data?.RoleList ?? []
  const nameOf = (key: string) => roleName(list, key)
  const own = data?.Source === "custom"
  const main: Row | null = !data ? null : {
    role: null, name: t("admin.brain.seat.main.name"), help: null, idle: false, unset: data.Source === "none" ? t("admin.brain.models.none") : "",
    server: data.Source === "default" ? t("admin.brain.models.default") : own ? `${PROTOCOLS[data.Protocol || "openai"]} · ${host(data.BaseURL)}` : "",
    key: own && data.KeySet, model: data.Source === "none" ? "" : data.Model,
  }
  const rowOf = (info: BrainRoleInfo): Row => {
    const role = info.Key
    const server = data?.RoleServers?.[role]
    const model = server?.Model ?? data?.RoleModels?.[role] ?? ""
    return {
      role, name: localized(info.Title, role), help: localized(info.About, "") || null, idle: info.NotInUse, model,
      server: server ? `${PROTOCOLS[server.Protocol || "openai"]} · ${host(server.BaseURL)}` : model ? t("admin.brain.models.atMain") : "",
      key: !!server?.KeySet, unset: model ? "" : unsetLine(list, info),
    }
  }
  // The main model stands alone; the roles by their group, however many the brain lists.
  const sections = !data || !main ? [] : [{ group: null, rows: [main] }, ...grouped(list, data.RoleGroups ?? []).map(({ group, roles }) => ({ group, rows: roles.map(rowOf) }))]
  const rows: Row[] = sections.flatMap((section) => section.rows)
  const edited = editing && rows.find((row) => row.role === editing.role)
  const line = (row: Row) => {
    // A role is set up on top of an own main model: the brain takes no role without one.
    const off = row.role !== null && !own
    // The last column has one width, so every row puts its texts on the same edges.
    return <li key={row.role ?? ""} data-role={row.role ?? "main"} className="grid grid-cols-1 gap-x-4 gap-y-1 py-3 text-sm md:grid-cols-[minmax(0,3fr)_minmax(0,3fr)_minmax(0,2fr)_10rem] md:items-center">
      <div className="min-w-0">
        <p className="break-words font-medium text-foreground">{row.name}</p>
        {row.help && <p className="text-xs text-muted-foreground">{row.help}</p>}
        {row.idle && <p className="text-xs text-[var(--ib-warn)]">{t("admin.brain.seat.notConnected")}</p>}
      </div>
      {row.unset ? <p className="min-w-0 text-muted-foreground md:col-span-2">{row.unset}</p> : <>
        <div className="min-w-0"><p className="break-words">{row.server}</p>{row.key && <p className="text-xs text-muted-foreground">{t("admin.brain.models.keySet")}</p>}</div>
        <p className="min-w-0 break-words">{row.model}</p>
      </>}
      {data?.Changeable && <Button type="button" variant="outline" className="justify-self-start md:justify-self-end" disabled={off}
        onClick={() => setEditing({ role: row.role, taken: 0 })}>{t(row.unset ? "admin.brain.models.set" : "admin.brain.models.change")}</Button>}
    </li>
  }

  return <AnalyticsBlock title={t("admin.brain.models.title")} actions={data?.Changeable && own &&
    <Button type="button" variant="outline" onClick={() => { setAskError(""); setAsking({ kind: "reset" }) }}>{t("admin.brain.models.reset")}</Button>}>
    {!data ? error ? <LoadError compact message={t("admin.brain.models.loadError")} error={error.cause} onRetry={() => void load()} /> : <LoadingArea compact label={t("admin.loading")} />
      : <>
        {sections.map((section, index) => <div key={section.group?.Key ?? index} className={index ? "border-t border-border" : undefined}>
          {section.group && <h3 className="pt-3 text-xs font-semibold text-muted-foreground">{localized(section.group.Title, section.group.Key)}</h3>}
          <ul className="divide-y divide-border">{section.rows.map(line)}</ul>
        </div>)}
        {!data.Changeable && <p className="mt-2 text-xs text-muted-foreground">{t("admin.brain.models.locked")}</p>}
        {data.Changeable && !own && rows.length > 1 && <p className="mt-2 text-xs text-muted-foreground">{t("admin.brain.models.mainFirst")}</p>}
      </>}
    {editing && data && edited && <ModelDialog key={`${editing.role}:${editing.taken}`} now={data} role={edited.role} name={edited.name} help={edited.help}
      removable={edited.role !== null && !edited.unset} taken={editing.taken > 0}
      onClose={() => { setEditing(null); void load() }} onDone={(next) => { setData(next); setEditing(null) }}
      onStale={() => void load().then(() => setEditing((now) => now && { ...now, taken: now.taken + 1 }))}
      onRemove={() => { if (edited.role) { setAskError(""); setAsking({ kind: "remove", role: edited.role }) } }} />}
    <ConfirmDialog open={asking !== null} onCancel={() => { if (!askBusy) setAsking(null) }} tone="danger" busy={askBusy} busyLabel={t("busy.saving")} error={askError}
      title={asking?.kind === "remove" ? t("admin.brain.models.remove.title", { name: nameOf(asking.role) }) : t("admin.brain.models.reset.title")}
      description={asking?.kind === "remove" ? t("admin.brain.models.remove.body") : t("admin.brain.models.reset.body")}
      confirmLabel={asking?.kind === "remove" ? t("admin.brain.models.remove") : t("admin.brain.models.reset.confirm")} onConfirm={() => void confirm()} />
  </AnalyticsBlock>
}
