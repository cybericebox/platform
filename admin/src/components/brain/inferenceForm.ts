import type { BrainInference, BrainInferenceChange } from "@/api/brain"

/** The kinds of a server of models the page offers: each speaks one protocol; some have a known address. */
export const KINDS = [
  { id: "own-server", protocol: "openai", address: "", needsKey: false },
  { id: "anthropic", protocol: "anthropic", address: "https://api.anthropic.com", needsKey: true },
  { id: "openai", protocol: "openai", address: "https://api.openai.com/v1", needsKey: true },
  { id: "ollama", protocol: "openai", address: "", needsKey: false },
] as const
export type KindID = (typeof KINDS)[number]["id"]

export const kindOf = (id: KindID) => KINDS.find((kind) => kind.id === id) ?? KINDS[0]

export type Draft = { kind: KindID; address: string; key: string; model: string; machines: string }

export function draftOf(now: BrainInference): Draft {
  const known = KINDS.find((kind) => kind.id === now.Preset)
    ?? (now.Protocol === "anthropic" ? kindOf("anthropic") : kindOf("own-server"))
  const own = now.Source === "custom"
  return { kind: known.id, address: own ? now.BaseURL : known.address, key: "", model: own ? now.Model : "", machines: own ? now.RoleModels?.machines ?? "" : "" }
}

/** The key goes with every new address or protocol, so the stored one is never sent anywhere else. */
export function keyAgain(now: BrainInference, draft: Draft): boolean {
  return now.Source !== "custom" || draft.address.trim() !== now.BaseURL || kindOf(draft.kind).protocol !== now.Protocol
}

/** Only what differs from the stored setting; a first own setting carries everything. */
export function changeOf(now: BrainInference, draft: Draft): BrainInferenceChange {
  const own = now.Source === "custom"
  const kind = kindOf(draft.kind)
  const change: BrainInferenceChange = {}
  if (!own || kind.protocol !== now.Protocol) change.Protocol = kind.protocol
  if (!own || draft.address.trim() !== now.BaseURL) change.BaseURL = draft.address.trim()
  if (!own || draft.kind !== now.Preset) change.Preset = draft.kind
  if (!own || draft.model.trim() !== now.Model) change.Model = draft.model.trim()
  const machines = draft.machines.trim()
  if (!own || machines !== (now.RoleModels?.machines ?? "")) change.RoleModels = machines ? { machines } : {}
  if (draft.key || keyAgain(now, draft)) change.AccessKey = draft.key
  return change
}

/** What stops the form from being sent: the field and the message key. */
export function draftProblems(now: BrainInference, draft: Draft): Partial<Record<"BaseURL" | "AccessKey" | "Model", "required" | "https">> {
  const problems: ReturnType<typeof draftProblems> = {}
  const address = draft.address.trim()
  if (!address) problems.BaseURL = "required"
  else if (!/^https:\/\/[^\s/]+/.test(address)) problems.BaseURL = "https"
  if (!draft.model.trim()) problems.Model = "required"
  if (!draft.key && keyAgain(now, draft) && kindOf(draft.kind).needsKey) problems.AccessKey = "required"
  return problems
}
