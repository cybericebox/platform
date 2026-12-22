/**
 * linkedVariants.ts — pure rules for linked variants. Mirrors the backend
 * (exerciseModel.SyncLinkedVariants / validateLinkedFlags); the server stays authoritative.
 * Nothing here mutates its input.
 */
import type { VariantFormValues } from "@/lib/exerciseSchemas"
import { TEMPLATE_PREFIX } from "@/lib/flagPattern"

type Solution = Pick<VariantFormValues["Tasks"][number]["Check"]["Answer"], "Values" | "Accept" | "Pattern" | "Options" | "Pairs" | "Distractors">
type OwnTask = { Check: { Answer: Partial<Solution> & { Values: string[] } }; Attachments: { FileID: string; Name: string }[] }

/** What a linked variant answers on its own: the solution fields; empty = the variant has none of its own. */
function ownSolution(answer: Partial<Solution> | undefined): Solution {
  return clone({ Values: answer?.Values ?? [], Accept: answer?.Accept ?? [], Pattern: answer?.Pattern ?? "", Options: answer?.Options ?? [], Pairs: answer?.Pairs ?? [], Distractors: answer?.Distractors ?? [] })
}

function clone<T>(value: T): T {
  return structuredClone(value)
}

/** Backend matchLinkedTask: by task id when the base id is set, else by position. */
function matchOwnTask(tasks: VariantFormValues["Tasks"], baseId: string, position: number) {
  if (baseId) {
    const byId = tasks.find((task) => task.ID === baseId)
    if (byId) return byId
  }
  if (position < tasks.length && (!baseId || !tasks[position].ID)) return tasks[position]
  return undefined
}

/**
 * The own device images of a linked variant (its ImageOverrides) that apply to its base: a container device of the
 * base with a non-empty image different from the base's. The daemon drops the others the same way.
 */
export function ownImages(variant: Pick<VariantFormValues, "ImageOverrides">, base: Pick<VariantFormValues, "Topology">): { DeviceID: string; Image: string; Name: string }[] {
  return base.Topology.Devices.flatMap((device) => {
    if (device.Type !== "node") return []
    const image = variant.ImageOverrides?.find((override) => override.DeviceID === device.ID)?.Image.trim() ?? ""
    return image && image !== device.Image ? [{ DeviceID: device.ID, Image: image, Name: device.Name }] : []
  })
}

/** The variant's own image list with one device set to `image`; the base's image (or empty) removes the entry. */
export function withOwnImage(overrides: VariantFormValues["ImageOverrides"], deviceId: string, image: string, baseImage: string): NonNullable<VariantFormValues["ImageOverrides"]> {
  const rest = (overrides ?? []).filter((override) => override.DeviceID !== deviceId)
  return image.trim() && image !== baseImage ? [...rest, { DeviceID: deviceId, Image: image }] : rest
}

function inheritFrom(base: VariantFormValues, own: { ID: string; ClientKey?: string; Index: number; Note: string; Weight: number; LinkedTo: string; CopyOf?: string; Tasks: VariantFormValues["Tasks"]; ImageOverrides?: VariantFormValues["ImageOverrides"] }): VariantFormValues {
  const applied = ownImages(own, base)
  const images = new Map(applied.map((image) => [image.DeviceID, image.Image]))
  const rebuilt = clone(base)
  // The topology is the base's, with the variant's own device images written in.
  rebuilt.Topology.Devices.forEach((device) => { const image = images.get(device.ID); if (image) device.Image = image })
  rebuilt.Tasks.forEach((task, position) => {
    const mine = matchOwnTask(own.Tasks, task.ID, position)
    Object.assign(task.Check.Answer, ownSolution(mine?.Check.Answer))
    task.Attachments = mine ? clone(mine.Attachments) : []
  })
  rebuilt.ID = own.ID
  // The variant keeps its own identity in this browser (its tasks and devices are the base's: the variant key tells them apart).
  if (own.ClientKey) rebuilt.ClientKey = own.ClientKey
  else delete rebuilt.ClientKey
  rebuilt.Index = own.Index
  rebuilt.Note = own.Note
  // A linked variant keeps its own issue weight and its own images (those that still apply, as the server keeps them).
  rebuilt.Weight = own.Weight
  rebuilt.ImageOverrides = applied.map(({ DeviceID, Image }) => ({ DeviceID, Image }))
  rebuilt.LinkedTo = own.LinkedTo
  if (own.CopyOf) rebuilt.CopyOf = own.CopyOf
  else delete rebuilt.CopyOf
  return rebuilt
}

/**
 * Rebuilds every linked variant from its base. Like the backend, it first unlinks every variant
 * whose base is missing, then checks self/chain links and rebuilds against that resolved list.
 */
export function syncLinkedVariants(variants: VariantFormValues[]): VariantFormValues[] {
  const findBase = (id: string) => variants.find((v) => v.ID !== "" && v.ID === id)
  const resolved = variants.map((variant) => (variant.LinkedTo && !findBase(variant.LinkedTo) ? { ...variant, LinkedTo: "" } : variant))
  const resolvedBase = (id: string) => resolved.find((v) => v.ID !== "" && v.ID === id)
  return resolved.map((variant, index) => {
    if (!variant.LinkedTo) return variant
    const base = resolvedBase(variant.LinkedTo)
    if (!base || resolved.indexOf(base) === index || base.LinkedTo) return variant
    return inheritFrom(base, variant)
  })
}

/** Deep, unlinked copy of a variant (its issue weight too); CopyOf remembers the stored source. */
export function copyVariant(source: VariantFormValues, index: number): VariantFormValues {
  const copy = clone(source)
  copy.ID = ""
  copy.Index = index
  copy.LinkedTo = ""
  // An independent copy owns its whole topology (with the images it showed): no own-image list.
  copy.ImageOverrides = []
  if (source.ID) copy.CopyOf = source.ID
  else delete copy.CopyOf
  return copy
}

/** A new variant linked to the base, with only its own flags, files and note (no own images); it starts with weight 1. */
export function newLinkedVariant(base: VariantFormValues, index: number, own: { Note: string; Tasks: OwnTask[] }): VariantFormValues {
  const created = clone(base)
  created.ID = ""
  created.Index = index
  created.Note = own.Note
  created.Weight = 1
  created.ImageOverrides = []
  created.LinkedTo = base.ID
  delete created.CopyOf
  created.Tasks.forEach((task, position) => {
    Object.assign(task.Check.Answer, ownSolution(own.Tasks[position]?.Check.Answer))
    task.Attachments = clone(own.Tasks[position]?.Attachments ?? [])
  })
  return created
}

/** Indexes of variants a new link may point to: saved and not linked themselves. */
export function baseCandidates(variants: Pick<VariantFormValues, "ID" | "LinkedTo">[]): number[] {
  return variants.flatMap((variant, index) => (variant.ID && !variant.LinkedTo ? [index] : []))
}

/** Indexes of the variants linked to the given base id. */
export function dependentsOf(variants: Pick<VariantFormValues, "LinkedTo">[], baseId: string): number[] {
  if (!baseId) return []
  return variants.flatMap((variant, index) => (variant.LinkedTo === baseId ? [index] : []))
}

/**
 * Duplicate fixed flags inside a group (a base plus its linked variants), compared per task
 * position. Templates and empty values are skipped; every variant repeating a flag of an earlier
 * one is reported once per task, at the index of its first repeated flag.
 */
export function linkedFlagConflicts(variants: VariantFormValues[]): { variantIndex: number; taskIndex: number; flagIndex: number }[] {
  const conflicts: { variantIndex: number; taskIndex: number; flagIndex: number }[] = []
  variants.forEach((base, baseIndex) => {
    if (base.LinkedTo || !base.ID) return
    const group = [baseIndex, ...dependentsOf(variants, base.ID)]
    if (group.length < 2) return
    base.Tasks.forEach((_, taskIndex) => {
      const owner = new Map<string, number>()
      const reported = new Set<number>()
      for (const variantIndex of group) {
        const flags = variants[variantIndex].Tasks[taskIndex]?.Check.Answer.Values ?? []
        flags.forEach((value, flagIndex) => {
          if (!value || value.startsWith(TEMPLATE_PREFIX)) return
          const previous = owner.get(value)
          if (previous !== undefined && previous !== variantIndex && !reported.has(variantIndex)) {
            reported.add(variantIndex)
            conflicts.push({ variantIndex, taskIndex, flagIndex })
          }
          owner.set(value, variantIndex)
        })
      }
    })
  })
  return conflicts.sort((a, b) => a.variantIndex - b.variantIndex || a.taskIndex - b.taskIndex)
}
