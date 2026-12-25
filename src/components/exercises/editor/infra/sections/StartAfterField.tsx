"use client"

import { useFormContext, useWatch } from "react-hook-form"
import { useT } from "@/i18n/useT"
import { CheckMenu } from "@/components/ui/check-menu"
import { FieldLabel } from "@/components/ui/field-label"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { startOrderChoices } from "@/lib/editor/startOrder"
import { FieldError, fieldProps, useFieldError } from "../../fieldErrors"

/** The other nodes this one is started after; nothing is chosen until the author chooses. */
export function StartAfterField({ variantIndex, deviceIndex, deviceId, disabled }: { variantIndex: number; deviceIndex: number; deviceId: string; disabled: boolean }) {
  const t = useT()
  const { control, setValue } = useFormContext<DraftFormValues>()
  const devices = useWatch({ control, name: `Variants.${variantIndex}.Topology.Devices` }) ?? []
  const path = `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.StartAfter` as const
  const chosen = devices.find((device) => device.ID === deviceId)?.StartAfter ?? []
  const error = useFieldError(path)
  const props = fieldProps(path, error)
  const choices = startOrderChoices(devices, deviceId)
  const names = chosen.map((id) => devices.find((device) => device.ID === id)?.Name ?? "").filter(Boolean)
  return <div className="min-w-0 @md:col-span-2">
    <FieldLabel className="mb-1" htmlFor={props.id} text={t("ed.c.main.startAfter")} help={{ intro: t("ed.c.main.startAfterHelp") }} />
    <CheckMenu {...props} label={t("ed.c.main.startAfter")} values={chosen} className="w-full" disabled={disabled || choices.length === 0}
      triggerContent={names.length ? names.join(", ") : <span className="text-muted-foreground">{t("ed.c.main.startAfterNone")}</span>}
      options={choices.map(({ device, blocked }) => ({ value: device.ID, label: device.Name, disabled: blocked !== null, description: blocked ? t(`ed.c.main.startAfter.${blocked}`) : undefined }))}
      onToggle={(id, checked) => setValue(path, checked ? [...chosen, id] : chosen.filter((value) => value !== id), { shouldDirty: true })} />
    <FieldError path={path} message={error || undefined} />
  </div>
}
