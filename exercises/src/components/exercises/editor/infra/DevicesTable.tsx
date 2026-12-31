"use client"

import { useT } from "@/i18n/useT"
import { useMemo } from "react"
import { useFormContext, useWatch } from "react-hook-form"
import { LocateFixed, Settings2, Trash2 } from "lucide-react"
import { t } from "@/i18n/t"
import { Button } from "@/components/ui/button"
import { EmptyState } from "@/components/ui/empty-state"
import { Table, TABLE_CELL, TABLE_HEAD_CELL, TABLE_HEAD_ROW } from "@/components/ui/table"
import { deliveriesOfTask } from "@/lib/editor/refs"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { gatewayKindOf, isGatewayType } from "@/lib/gatewayTypes"
import { gatewaysOverLimit } from "@/lib/editor/schemas/infra"
import { useMaxLabGateways } from "../gatewayLimit"
import { FieldError, fieldProps } from "../fieldErrors"
import { topologyIconFor } from "@/lib/topologyIcons"
import { cn } from "@/utils/cn"
import { TopologyGlyph } from "../../TopologyGlyph"
import { RowActions } from "../kit"
import { parsePlatformRef } from "../../ImageUpload"

function accessWords(access: DraftFormValues["Variants"][number]["Topology"]["Devices"][number]["Access"]): string {
  if (access.length === 0) return t("ed.c.devices.accessNone")
  return access.map((entry) => entry.Kind === "http" ? t("ed.c.devices.accessWeb") : entry.Kind === "terminal" ? t("ed.c.devices.accessTerminal") : entry.Kind === "vnc" ? t("ed.c.vm.screen") : entry.Kind.toUpperCase()).join(", ")
}

/** “Devices”: every node of the schema in one table; the name shows it on the schema, the row actions open the editor or remove it. */
export function DevicesTable({ variantIndex, readOnly, selectedKey, onShow, onConfigure, onRemove, onAdd }: {
  /** The first device, offered in the empty block. */
  onAdd?: () => void
  variantIndex: number
  readOnly: boolean
  selectedKey: string | null
  onShow: (key: string) => void
  onConfigure: (key: string) => void
  onRemove: (key: string) => void
}) {
  const t = useT()
  const { control } = useFormContext<DraftFormValues>()
  const topology = useWatch({ control, name: `Variants.${variantIndex}.Topology` })
  const taskList = useWatch({ control, name: `Variants.${variantIndex}.Tasks` })
  const maxGateways = useMaxLabGateways()

  const rows = useMemo(() => {
    if (!topology) return []
    const tasks = taskList ?? []
    const linksOf = (match: (endpoint: { Kind: string; DeviceID: string }) => boolean) => topology.Connections.filter((connection) => connection.Endpoints.some(match)).length
    const related = (deviceId: string) => tasks.filter((task) => (task.Check?.Kind === "state" && task.Check.State.Conditions.some((condition) => condition.DeviceID === deviceId))
      || deliveriesOfTask(topology, task.Key).some((delivery) => delivery.deviceId === deviceId)).length
    const overLimit = new Set(maxGateways === null ? [] : gatewaysOverLimit(topology.Devices, maxGateways))
    return topology.Devices.map((device, index) => {
      const gateway = isGatewayType(device.Type)
      return {
        key: device.ID, name: device.Name || t("admin.exTopo.unnamedDevice"), glyph: isGatewayType(device.Type) ? gatewayKindOf(device.Type) : topologyIconFor(device, topology.VisualRender),
        type: gateway ? t(device.Type === "vpn_gateway" ? "admin.exTopo.vpn" : "admin.exTopo.internet") : device.Type === "node" ? t("ed.c.panel.kindNode") : device.Type === "hub" ? t("ed.c.panel.kindHub") : t("ed.c.panel.kindSwitch"),
        image: device.Type === "node" ? device.Image.trim() : "", node: device.Type === "node" || gateway, links: linksOf((endpoint) => endpoint.DeviceID === device.ID),
        tasks: device.Type === "node" ? related(device.ID) : null, access: device.Type === "node" ? accessWords(device.Access) : null,
        limitError: overLimit.has(index) && maxGateways !== null ? t("ed.c.val.gatewayLimit", { max: maxGateways }) : null,
      }
    })
  }, [topology, taskList, maxGateways, t])

  // Nothing yet: the picture, the words and the way on stand in the middle of the block.
  if (rows.length === 0) return <div className="flex min-h-48 flex-1 items-center justify-center rounded-lg border border-border bg-card">
    <EmptyState picture="table" message={t(readOnly ? "ed.c.devices.empty" : "ed.c.devices.emptyEditable")} action={!readOnly && onAdd && <Button type="button" onClick={onAdd}>{t("ed.c.devices.add")}</Button>} />
  </div>

  return <Table label={t("ed.c.devices.title")} className="infra-cards @min-[61.25rem]:min-w-[61.25rem] table-fixed" regionClassName="infra-devices flex-1 rounded-lg border border-border bg-card">
    <thead>
      <tr className={TABLE_HEAD_ROW}>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[19%]")}>{t("ed.c.devices.device")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[23%]")}>{t("ed.c.devices.type")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[17%]")}>{t("ed.c.devices.image")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[12%]")}>{t("ed.c.devices.links")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[13%]")}>{t("ed.c.devices.tasks")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[13%]")}>{t("ed.c.devices.access")}</th>
        <th scope="col" className={cn(TABLE_HEAD_CELL, "w-[6.5rem] px-1")}><span className="sr-only">{t("admin.exTopo.overview.actions")}</span></th>
      </tr>
    </thead>
    <tbody>{rows.map((row) => <tr key={row.key} data-selected={selectedKey === row.key || undefined} className="group h-10 transition-colors hover:bg-[var(--ib-hover)] data-[selected]:bg-accent/60">
        <td className={cn(TABLE_CELL, "infra-name min-w-0")}>
          <button type="button" aria-label={t("ed.c.devices.showN", { name: row.name })} onClick={() => onShow(row.key)}
            aria-invalid={row.limitError ? true : undefined} aria-describedby={fieldProps(`${row.key}-limit`, row.limitError ?? undefined)["aria-describedby"]}
            className="flex max-w-full items-center gap-2 rounded-sm text-left font-medium hover:text-primary focus-visible:outline-2 focus-visible:outline-primary">
            <TopologyGlyph kind={row.glyph} className="h-5 w-5 shrink-0 text-foreground" /><span className="truncate">{row.name}</span>
          </button>
          {row.limitError && <FieldError path={`${row.key}-limit`} message={row.limitError} className="mt-0.5" />}
        </td>
        <td className={cn(TABLE_CELL, "whitespace-normal break-words text-muted-foreground")} data-label={t("ed.c.devices.type")}>{row.type}</td>
        <td className={cn(TABLE_CELL, "truncate font-mono text-[13px]")} data-label={t("ed.c.devices.image")}>{row.image ? (parsePlatformRef(row.image)?.name ?? row.image) : "—"}</td>
        <td className={cn(TABLE_CELL, "tabular-nums")} data-label={t("ed.c.devices.links")}>{row.links}</td>
        <td className={cn(TABLE_CELL, "tabular-nums")} data-label={t("ed.c.devices.tasks")}>{row.tasks ?? "—"}</td>
        <td className={cn(TABLE_CELL, "truncate")} data-label={t("ed.c.devices.access")}>{row.access ?? "—"}</td>
        <td className={cn(TABLE_CELL, "infra-actions px-1 py-1")}><RowActions actions={[
          row.node
            ? { key: "settings", label: readOnly ? t("ed.c.panel.view") : t("ed.c.panel.configure"), icon: <Settings2 aria-hidden="true" className="h-4 w-4" />, onSelect: () => onConfigure(row.key) }
            : { key: "show", label: t("ed.c.devices.show"), icon: <LocateFixed aria-hidden="true" className="h-4 w-4" />, onSelect: () => onShow(row.key) },
          ...(readOnly ? [] : [{ key: "remove", label: t("ed.c.devices.removeN", { name: row.name }), icon: <Trash2 aria-hidden="true" className="h-4 w-4" />, danger: true, onSelect: () => onRemove(row.key) }]),
        ]} /></td>
      </tr>)}</tbody>
  </Table>
}
