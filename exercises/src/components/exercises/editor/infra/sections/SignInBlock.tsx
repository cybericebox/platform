"use client"

import { Controller, useFieldArray, useFormContext, useWatch } from "react-hook-form"
import { Plus } from "lucide-react"
import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field-label"
import { emptySignIn, SIGN_IN_LIMITS } from "@/lib/editor/schemas/infra"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { ConfirmRemoveAction } from "../../../ConfirmRemoveAction"
import { FieldError, fieldProps, useFieldError } from "../../fieldErrors"
import { RefField, SwitchBlock, SwitchList } from "../../kit"
import { Block, InputField, devicePath } from "../fields"
import type { SectionProps } from "./MainSection"

type Props = SectionProps & { requestVariable: (insert: (name: string) => void) => void }

/** “How the learner connects”: the sign-in entries of a device, shown to the learner while their lab runs. */
export function SignInBlock({ variantIndex, deviceIndex, disabled, requestVariable }: Props) {
  const t = useT()
  const { control } = useFormContext<DraftFormValues>()
  const name = `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.SignIn` as const
  const { fields, append, remove } = useFieldArray({ control, name })
  const full = fields.length >= SIGN_IN_LIMITS.entries
  return <Block id="device-sign-in" title={t("ed.c.signIn.title")} count={fields.length} description={t("ed.c.signIn.description")}
    actions={disabled ? undefined : <Button type="button" variant="outline" disabled={full} onClick={() => append(emptySignIn())}><Plus aria-hidden="true" className="h-4 w-4" />{t("ed.c.signIn.add")}</Button>}>
    <FieldError path={name} />
    <div className="space-y-3">
      {fields.map((field, index) => <Entry key={field.id} variantIndex={variantIndex} deviceIndex={deviceIndex} index={index} disabled={disabled} requestVariable={requestVariable} onRemove={() => remove(index)} />)}
    </div>
  </Block>
}

function Entry({ variantIndex, deviceIndex, index, disabled, requestVariable, onRemove }: Props & { index: number; onRemove: () => void }) {
  const t = useT()
  const { control } = useFormContext<DraftFormValues>()
  const base = `${devicePath(variantIndex, deviceIndex)}.SignIn.${index}`
  const path = `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.SignIn.${index}` as const
  const find = useWatch({ control, name: `${path}.Find` }) ?? false
  const note = useWatch({ control, name: `${path}.Note` }) ?? ""
  const n = index + 1
  return <div role="group" aria-label={t("ed.c.signIn.entry", { n })} className="space-y-3 rounded-md border border-border p-3">
    <div className="flex items-start gap-3">
    <div className="flex min-w-0 flex-1 flex-wrap items-start gap-3">
      <InputField name={`${base}.Name`} label={t("ed.c.signIn.name")} required disabled={disabled} maxLength={SIGN_IN_LIMITS.Name}
        // Room for its error is kept: it appears as the field is left, and nothing below may move under the pointer.
        className="min-h-[4.75rem] w-64 max-w-full" placeholder={t("ed.c.signIn.namePlaceholder")} />
      <InputField name={`${base}.Port`} label={t("ed.c.access.port")} number mono disabled={disabled} className="w-32" />
    </div>
      {!disabled && <ConfirmRemoveAction ariaLabel={t("ed.c.signIn.remove", { n })} onClick={onRemove} className="h-8 w-8" />}
    </div>
    {!find && <>
      <div className="flex flex-wrap items-start gap-3">
        <VariableField name={`${path}.User`} label={t("ed.c.signIn.user")} variantIndex={variantIndex} disabled={disabled} requestVariable={requestVariable} />
        <VariableField name={`${path}.Password`} label={t("ed.c.signIn.password")} variantIndex={variantIndex} disabled={disabled} requestVariable={requestVariable} help={t("ed.c.signIn.passwordHelp")} />
      </div>
      <InputField name={`${base}.Command`} label={t("ed.c.signIn.command")} mono disabled={disabled} maxLength={SIGN_IN_LIMITS.Command} placeholder={t("ed.c.signIn.commandPlaceholder")}
        help={{ intro: t("ed.c.signIn.commandHelp") }} />
    </>}
    <SwitchList>
      <Controller control={control} name={`${path}.Find`} render={({ field }) => <SwitchBlock label={t("ed.c.signIn.find")} checked={field.value ?? false} disabled={disabled} onCheckedChange={field.onChange}
        help={{ intro: t("ed.c.signIn.findHelp"), default: t("ed.c.access.off") }} />} />
    </SwitchList>
    {(find || note !== "") && <InputField name={`${base}.Note`} label={t("ed.c.signIn.note")} disabled={disabled} maxLength={SIGN_IN_LIMITS.Note} />}
  </div>
}

function VariableField({ name, label, help, variantIndex, disabled, requestVariable }: {
  name: `Variants.${number}.Topology.Devices.${number}.SignIn.${number}.${"User" | "Password"}`
  label: string
  help?: string
  variantIndex: number
  disabled: boolean
  requestVariable: Props["requestVariable"]
}) {
  const { control } = useFormContext<DraftFormValues>()
  const error = useFieldError(name)
  const props = fieldProps(name, error)
  return <div className="w-64 max-w-full min-w-0">
    <FieldLabel text={label} htmlFor={props.id} className="mb-1" help={help ? { intro: help } : undefined} />
    <Controller control={control} name={name} render={({ field }) => <RefField {...props} ref={field.ref} variantIndex={variantIndex} value={field.value ?? ""} onValueChange={field.onChange} onBlur={field.onBlur}
      variablesOnly disabled={disabled} aria-label={label} onNewVariable={requestVariable} />} />
    <FieldError path={name} />
  </div>
}
