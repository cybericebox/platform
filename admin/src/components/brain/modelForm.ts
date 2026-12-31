import type { BrainInference, BrainInferenceChange, BrainProtocol, BrainRole } from "@/api/brain"

/** One model as the form holds it; the key is only what was typed now. */
export type Draft = { protocol: BrainProtocol; address: string; key: string; model: string }

const own = (now: BrainInference) => now.Source === "custom"

/** The protocol and address of the main model: what a role without a server of its own is asked of. */
function mainServer(now: BrainInference): { protocol: BrainProtocol; address: string } {
  return { protocol: now.Protocol || "openai", address: own(now) ? now.BaseURL : "" }
}

/** The form of the main model (role null) or of a role. A role that is not set starts at the server of the main one. */
export function draftOf(now: BrainInference, role: string | null): Draft {
  const main = mainServer(now)
  if (role === null) return { ...main, key: "", model: own(now) ? now.Model : "" }
  const server = now.RoleServers?.[role]
  if (server) return { protocol: server.Protocol || main.protocol, address: server.BaseURL, key: "", model: server.Model }
  return { ...main, key: "", model: now.RoleModels?.[role] ?? "" }
}

/** Whether the address or the protocol is another one than what is stored for this model: a stored key never follows. */
export function moved(now: BrainInference, role: string | null, draft: Draft): boolean {
  if (role === null && !own(now)) return true
  const stored = draftOf(now, role)
  return draft.address.trim() !== stored.address || draft.protocol !== stored.protocol
}

/** A role uses a key of its own when one is stored for it. */
export function keyStored(now: BrainInference, role: string | null): boolean {
  if (role === null) return own(now) && now.KeySet
  return !!now.RoleServers?.[role]?.KeySet
}

/** Only what differs from the stored main model; a first own setting carries everything. */
export function mainChange(now: BrainInference, draft: Draft): BrainInferenceChange {
  const change: BrainInferenceChange = {}
  if (!own(now) || draft.protocol !== now.Protocol) {
    change.Protocol = draft.protocol
    change.Preset = draft.protocol === "anthropic" ? "anthropic" : "own-server"
  }
  if (!own(now) || draft.address.trim() !== now.BaseURL) change.BaseURL = draft.address.trim()
  if (!own(now) || draft.model.trim() !== now.Model) change.Model = draft.model.trim()
  if (draft.key || moved(now, null, draft)) change.AccessKey = draft.key
  return change
}

/** A role as it is sent. The key goes when typed, and with a new address or protocol (empty: the server takes none, or it is the main one). */
export function roleValue(now: BrainInference, role: string, draft: Draft): BrainRole {
  return { Protocol: draft.protocol, BaseURL: draft.address.trim(), Model: draft.model.trim(), ...(draft.key || moved(now, role, draft) ? { AccessKey: draft.key } : {}) }
}

/** What stops the form from being sent: the field and why. */
export function draftProblems(draft: Draft): Partial<Record<"BaseURL" | "Model", "required" | "https">> {
  const problems: ReturnType<typeof draftProblems> = {}
  const address = draft.address.trim()
  if (!address) problems.BaseURL = "required"
  else if (!/^https:\/\/[^\s/]+/.test(address)) problems.BaseURL = "https"
  if (!draft.model.trim()) problems.Model = "required"
  return problems
}
