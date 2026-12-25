/**
 * presetLabels.ts — the texts of device resource presets, shared by the resource select and the elevation dialog.
 * “Block” is spelled out and declined; the unit is explained once, in the select's help and menu header.
 */
import { getLocale } from "@/lib/language"
import type { ResourcesConfig } from "@/api/exercises/capabilities"
import { t } from "@/i18n/t"
import { formatCPU, formatMemory, type Preset } from "@/lib/deviceResources"

/** `prefix.one|few|many|other` by the plural rule of the language shown. */
export function pluralKey(prefix: string, count: number): string {
  return `${prefix}.${new Intl.PluralRules(getLocale()).select(count)}`
}

/** "8 blocks". */
export function blocksLabel(count: number): string {
  return t(pluralKey("exercises.res.blocks", count), { count })
}

/** «2 CPU · 2Gi». */
export function amountLabel(cpuMillicores: number, memoryBytes: number): string {
  return t("exercises.res.amount", { cpu: formatCPU(cpuMillicores), memory: formatMemory(memoryBytes) })
}

/** "8 blocks · 2 CPU · 2Gi". */
export function blockHint(blocks: number, cpuMillicores: number, memoryBytes: number): string {
  return `${blocksLabel(blocks)} · ${amountLabel(cpuMillicores, memoryBytes)}`
}

/** "Standard · 8 blocks · 2 CPU · 2Gi": one text for the select option and the elevation dialog. */
export function presetOptionLabel(preset: Preset): string {
  return `${t(`exercises.res.preset.${preset.ID}`)} · ${blockHint(preset.Blocks, preset.CPUMillicores, preset.MemoryBytes)}`
}

/** What one block is and what needs no approval. */
export function unitHelp(config: ResourcesConfig): string {
  return t("exercises.res.unitHelp", {
    cpu: formatCPU(config.Block.CPUMillicores),
    memory: formatMemory(config.Block.MemoryBytes),
    upTo: t(pluralKey("exercises.res.blocksUpTo", config.FrameBlocks), { count: config.FrameBlocks }),
    frameCpu: formatCPU(config.Frame.CPUMillicores),
    frameMemory: formatMemory(config.Frame.MemoryBytes),
  })
}
