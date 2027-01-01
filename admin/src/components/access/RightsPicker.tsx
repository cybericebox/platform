"use client"
import { unglue } from "@ui/i18n/shortWords"
import { getLocale } from "@/lib/language"
import { useT } from "@/i18n/useT"
import { useState } from "react"
import { ChevronDown, ChevronRight, KeyRound } from "lucide-react"
import type { ObjectClass, RightInfo, RoleKind } from "@/api/access"
import { Checkbox } from "@/components/ui/checkbox"
import { EmptyState } from "@/components/ui/empty-state"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { SearchInput } from "@ui/table/search-input"
import { Segmented } from "@/components/ui/segmented"
import { Switch } from "@/components/ui/switch"
import { TableWrap } from "@ui/table/DsTable"
import { fitsKind, groupRights, rightLabel, withRight, withoutRight } from "@/lib/accessModel"

const CLASSES: ObjectClass[] = ["platform", "event", "module"]

/**
 * The rights of a role: a switch per kind of object, sections that fold, search and the ones that need a second factor.
 * Only the sections with something chosen start open; a search opens what it finds.
 */
export function RightsPicker({ kind, catalogue, chosen, held, readOnly, onChange }: {
  kind: RoleKind
  catalogue: RightInfo[]
  chosen: ReadonlySet<string>
  held: ReadonlySet<string>
  readOnly: boolean
  onChange: (next: Set<string>) => void
}) {
  const t = useT()
  const fitting = catalogue.filter((r) => fitsKind(r, kind))
  const classes = CLASSES.filter((c) => fitting.some((r) => r.Object === c))
  const [tab, setTab] = useState<ObjectClass>(() => classes.find((c) => fitting.some((r) => r.Object === c && chosen.has(r.Right))) ?? classes[0])
  const [open, setOpen] = useState<Set<string>>(() => new Set(groupRights(fitting).filter((g) => g.block === "modules" || g.rights.some((r) => chosen.has(r.Right))).map((g) => g.block)))
  const [search, setSearch] = useState("")
  const [factorOnly, setFactorOnly] = useState(false)

  const needle = search.trim().toLocaleLowerCase(getLocale())
  const filtering = !!needle || factorOnly
  const shown = fitting.filter((r) => (!factorOnly || r.SecondFactor) && (!needle || unglue(rightLabel(r.Right)).toLocaleLowerCase(getLocale()).includes(needle)))
  const found = (c: ObjectClass) => shown.filter((r) => r.Object === c).length
  // A search that finds nothing on this tab shows the tab where it does.
  const current = filtering && !found(tab) ? classes.find(found) ?? tab : tab

  const toggle = (rights: RightInfo[], on: boolean) => onChange(rights.reduce<Set<string>>(
    (set, r) => on ? (held.has(r.Right) ? withRight(set, r.Right, catalogue) : set) : (held.has(r.Right) ? withoutRight(set, r.Right, catalogue) : set), new Set(chosen)))
  const fold = (block: string) => setOpen((now) => { const next = new Set(now); if (!next.delete(block)) next.add(block); return next })

  return (
    <TableWrap fill label={t("admin.access.tab.rights")} rows={8}
      toolbar={<>
        <SearchInput value={search} onChange={setSearch} label={t("admin.access.rights.search")} />
        {classes.length > 1 && <Segmented<ObjectClass> label={t("admin.access.tabs")} value={current} onChange={setTab}
          options={classes.map((c) => ({ value: c, label: `${t(`admin.access.class.${c}`)}${filtering ? ` · ${found(c)}` : ""}` }))} />}
        <span className="ml-auto flex items-center gap-2 text-sm">
          <Switch id="rights-factor-only" checked={factorOnly} onCheckedChange={setFactorOnly} />
          <label htmlFor="rights-factor-only">{t("admin.access.rights.secondFactorOnly")}</label>
        </span>
      </>}
      footer={<span className="text-sm text-muted-foreground">{t("admin.access.rights.chosen", { chosen: fitting.filter((r) => chosen.has(r.Right)).length, total: fitting.length })}</span>}>
      {!found(current) ? <EmptyState className="h-full min-h-60" picture="search" message={t("admin.access.rights.empty")} /> : (
            <div className="divide-y divide-border">
              {groupRights(fitting.filter((r) => r.Object === current)).map((group) => {
                const visible = group.rights.filter((r) => shown.includes(r))
                if (!visible.length) return null
                const expanded = filtering || open.has(group.block)
                const on = group.rights.filter((r) => chosen.has(r.Right)).length
                const changeable = visible.filter((r) => held.has(r.Right))
                // The box shows what the role holds; a click acts on what the person may change.
                const all = visible.every((r) => chosen.has(r.Right))
                const some = !all && visible.some((r) => chosen.has(r.Right))
                const name = t(`admin.access.block.${group.block}`)
                const bodyID = `rights-${group.block}`
                return (
                  <section key={group.block} aria-label={name}>
                    <div className="flex min-h-12 items-center gap-3 px-4">
                      <Checkbox ref={(node) => { if (node) node.indeterminate = some }} checked={all} disabled={readOnly || !changeable.length}
                        aria-label={t("admin.access.rights.all", { name })} onChange={() => toggle(visible, !changeable.every((r) => chosen.has(r.Right)))} />
                      <button type="button" aria-expanded={expanded} aria-controls={bodyID} disabled={filtering} onClick={() => fold(group.block)}
                        className="flex min-h-12 min-w-0 flex-1 items-center justify-between gap-3 text-left">
                        <span className="min-w-0 text-sm"><span className="font-semibold text-foreground">{name}</span>
                          <span className="text-muted-foreground"> · {t("admin.access.rights.count", { chosen: on, total: group.rights.length })}</span></span>
                        {expanded ? <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" /> : <ChevronRight aria-hidden="true" className="h-4 w-4 shrink-0 text-muted-foreground" />}
                      </button>
                    </div>
                    {expanded && <div id={bodyID} className="grid gap-x-8 gap-y-2 px-4 pb-4 pl-11 md:grid-cols-2 xl:grid-cols-3">
                      {visible.map((right) => {
                        const notHeld = !held.has(right.Right)
                        const box = <Checkbox checked={chosen.has(right.Right)} disabled={readOnly || notHeld} label={rightLabel(right.Right)}
                          onChange={(event) => toggle([right], event.target.checked)} />
                        return (
                          <div key={right.Right} className="flex min-w-0 items-start gap-1.5">
                            {notHeld && !readOnly ? <HoverTooltip text={t("admin.access.rights.notHeld")}><span tabIndex={0} className="inline-block opacity-60">{box}</span></HoverTooltip> : box}
                            {right.SecondFactor && <HoverTooltip text={t("admin.access.rights.needsFactor")}>
                              <span tabIndex={0} role="img" aria-label={t("admin.access.rights.needsFactor")} className="mt-0.5 inline-flex shrink-0 text-muted-foreground"><KeyRound aria-hidden="true" className="h-3.5 w-3.5" /></span>
                            </HoverTooltip>}
                          </div>
                        )
                      })}
                    </div>}
                  </section>
                )
              })}
            </div>
      )}
    </TableWrap>
  )
}
