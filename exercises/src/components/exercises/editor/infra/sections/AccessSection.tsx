"use client"

import { useT } from "@/i18n/useT"
import { useFormContext, useWatch } from "react-hook-form"
import { ACCESS_KINDS, type AccessKind } from "@/api/exercises/model"
import type { SelectMenuOption } from "@ui/controls/select-menu"
import { emptyAccess } from "@/lib/editor/schemas/infra"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { SwitchBlock, SwitchList } from "../../kit"
import { useLabSupport } from "../../labCapabilities"
import { InputField, SelectField, devicePath } from "../fields"
import type { SectionProps } from "./MainSection"
import { SignInBlock } from "./SignInBlock"

const PROTOCOLS: SelectMenuOption[] = [{ value: "http", label: "http" }, { value: "https", label: "https" }]

/** “Access”: one switch row per kind, at most one entry per kind in `Access`; a present entry is "on". */
export function AccessSection({ variantIndex, deviceIndex, disabled, requestVariable = () => {} }: SectionProps & { requestVariable?: (insert: (name: string) => void) => void }) {
  const t = useT()
  const { control, setValue } = useFormContext<DraftFormValues>()
  const dp = devicePath(variantIndex, deviceIndex)
  const access = useWatch({ control, name: `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.Access` }) ?? []
  const support = useLabSupport()
  const indexOf = (kind: AccessKind) => access.findIndex((entry) => entry.Kind === kind)

  function toggle(kind: AccessKind, on: boolean) {
    const rest = access.filter((entry) => entry.Kind !== kind)
    const next = (on ? [...rest, emptyAccess(kind)] : rest).sort((a, b) => ACCESS_KINDS.indexOf(a.Kind) - ACCESS_KINDS.indexOf(b.Kind))
    setValue(`Variants.${variantIndex}.Topology.Devices.${deviceIndex}.Access`, next, { shouldDirty: true, shouldValidate: true })
  }

  const web = indexOf("http")
  const terminal = indexOf("terminal")
  const webLab = support({ access: "http" })
  const terminalLab = support({ access: "terminal" })

  const profile = useWatch({ control, name: `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.Profile` })
  const clipboard = useWatch({ control, name: `Variants.${variantIndex}.Topology.Devices.${deviceIndex}.VM.ClipboardAgent` }) ?? false

  // A virtual machine is reached by its screen only.
  if (profile === "vm") {
    const screen = indexOf("vnc")
    const screenLab = support({ access: "vnc" })
    return <div className="space-y-5"><SwitchList>
      <SwitchBlock label={t("ed.c.vm.screen")} checked={screen >= 0} onCheckedChange={(on) => toggle("vnc", on)} disabled={disabled}
        unavailable={screen < 0 && screenLab.state === "disabled" ? screenLab.reason : undefined}
        help={{ intro: t("ed.c.vm.screenHelp"), default: [t("ed.c.access.off"), screenLab.state === "warn" ? screenLab.reason : ""].filter(Boolean).join(" ") }} />
      <SwitchBlock label={t("ed.c.vm.clipboard")} checked={clipboard} disabled={disabled}
        onCheckedChange={(on) => setValue(`Variants.${variantIndex}.Topology.Devices.${deviceIndex}.VM.ClipboardAgent`, on, { shouldDirty: true })}
        help={{ intro: t("ed.c.vm.clipboardHelp"), default: t("ed.c.access.off") }} />
    </SwitchList>
    <SignInBlock variantIndex={variantIndex} deviceIndex={deviceIndex} disabled={disabled} requestVariable={requestVariable} /></div>
  }

  return <div className="space-y-5"><SwitchList>
    <SwitchBlock label={t("ed.c.access.web")} checked={web >= 0} onCheckedChange={(on) => toggle("http", on)} disabled={disabled}
      unavailable={web < 0 && webLab.state === "disabled" ? webLab.reason : undefined}
      help={{ intro: t("ed.c.h.web"), default: [t("ed.c.access.off"), webLab.state === "warn" ? webLab.reason : ""].filter(Boolean).join(" ") }}>
      {web >= 0 && <>
        <div className="flex flex-wrap items-start gap-3">
          <InputField name={`${dp}.Access.${web}.Port`} label={t("ed.c.access.port")} required number mono disabled={disabled} className="w-40"
            help={{ intro: [t("ed.c.h.port1"), t("ed.c.h.port2")] }} />
          <SelectField name={`${dp}.Access.${web}.Protocol`} label={t("ed.c.access.protocol")} required options={PROTOCOLS} disabled={disabled} className="w-40"
            help={{ intro: t("ed.c.h.protocol"), items: [{ term: "http", text: t("ed.c.h.protocolHttp") }, { term: "https", text: t("ed.c.h.protocolHttps") }] }} />
        </div>
      </>}
    </SwitchBlock>
    <SwitchBlock label={t("ed.c.access.terminal")} checked={terminal >= 0} onCheckedChange={(on) => toggle("terminal", on)} disabled={disabled}
      unavailable={terminal < 0 && terminalLab.state === "disabled" ? terminalLab.reason : undefined}
      help={{ intro: [t("ed.c.access.terminalHelp1"), t("ed.c.access.terminalHelp2")], default: [t("ed.c.access.off"), t("ed.c.help.consoleEvents"), terminalLab.state === "warn" ? terminalLab.reason : ""].filter(Boolean).join(" ") }}>
      {terminal >= 0 && <>
        <div className="flex flex-wrap items-start gap-3">
          <InputField name={`${dp}.Access.${terminal}.Command`} label={t("ed.c.access.command")} mono disabled={disabled} className="w-64 max-w-full" placeholder={t("ed.c.ph.shell")}
            help={{ intro: t("ed.c.h.terminalCmd"), default: t("ed.c.h.terminalCmdDefault") }} />
          <InputField name={`${dp}.Access.${terminal}.User`} label={t("ed.c.access.user")} disabled={disabled} className="w-64 max-w-full" placeholder={t("ed.c.access.userPlaceholder")}
            help={{ intro: t("ed.c.h.terminalUser"), default: t("ed.c.h.terminalUserDefault") }} />
        </div>
      </>}
    </SwitchBlock>
  </SwitchList>
  <SignInBlock variantIndex={variantIndex} deviceIndex={deviceIndex} disabled={disabled} requestVariable={requestVariable} /></div>
}
