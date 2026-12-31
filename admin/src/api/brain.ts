/**
 * brain.ts — the platform's connection to Cyber Brain. Full access only. The enrollment token is one-time and never comes back.
 */
import { apiDelete, apiGet, apiPost, apiPut } from "@/api/client"

const BASE = "/api/brain/connection"

/** The right that sees and changes the connection; only full access holds it. */
export const BRAIN_RIGHT = "brain.connection"

export type BrainConnection = {
  State: "off" | "connected" | "unreachable"
  Endpoint: string
  GRPCEndpoint: string
  Tenant: string
  CertExpiresAt: string | null
  ConnectedAt: string | null
  CheckedAt: string | null
  /** Why it does not answer, as a code: `admin.brain.error.<code>`. */
  Error: "" | "secrets_key" | "stored" | "certificate_refused" | "certificate_untrusted" | "failure" | "unreachable" | "grpc_unreachable"
}
export type BrainConnectInput = { Endpoint: string; EnrollmentToken: string; CAPEM: string }

export const getBrainConnection = () => apiGet<BrainConnection>(BASE)
/** Connects, or connects again: the stored connection is replaced only when the new one works. */
export const connectBrain = (input: BrainConnectInput) => apiPost<BrainConnection>(BASE, input)
export const checkBrain = () => apiPost<BrainConnection>(`${BASE}/check`, {})
export const disconnectBrain = () => apiDelete<void>(BASE)

const MODELS = "/api/brain/inference"

/** Where the models of Cyber Brain come from. The access key never comes back, only whether there is one. */
export type BrainInference = {
  /** false: the connected Cyber Brain has no such setting. */
  Supported: boolean
  Changeable: boolean
  KeySet: boolean
  Source: "none" | "default" | "custom"
  Protocol: "" | "openai" | "anthropic"
  BaseURL: string
  Model: string
  Preset: string
  Revision: string
  RoleModels: Record<string, string> | null
  /** The roles with a server of their own. */
  RoleServers?: Record<string, BrainRoleServer> | null
  /** The roles the connected Cyber Brain has, in the order it shows them, with their texts. */
  RoleList?: BrainRoleInfo[] | null
  RoleGroups?: BrainRoleGroup[] | null
  UpdatedAt: string | null
}
/** A text in the languages the brain knows: "uk", "en", ... */
export type Localized = Record<string, string> | null
export type BrainRoleInfo = {
  Key: string
  Group: string
  Title: Localized
  About: Localized
  /** What works while the role has no model of its own. */
  StandIn: "main_model" | "other_role" | "left_out" | ""
  StandInRole: string
  NeedsPictures: boolean
  /** Can be set up before anything uses it. */
  NotInUse: boolean
}
export type BrainRoleGroup = { Key: string; Title: Localized }
/** What to change; an absent field stays as it is. A new address or protocol needs AccessKey with it. */
export type BrainInferenceChange = {
  Protocol?: "openai" | "anthropic"
  BaseURL?: string
  AccessKey?: string
  Model?: string
  RoleModels?: Record<string, string>
  Preset?: string
}
export type BrainModelCheck = { Model: string; Problem: "" | "unreachable" | "certificate" | "key_refused" | "model_unknown" | "limit" | "not_understood" | "server_failed" | "no_pictures" | "failed"; Role?: string }
export type BrainInferenceCheck = { Checks: BrainModelCheck[]; Offered: string[] | null }

export const getBrainInference = () => apiGet<BrainInference>(MODELS)
export const setBrainInference = (change: BrainInferenceChange, Revision: string) => apiPut<BrainInference>(MODELS, { ...change, Revision })
export const resetBrainInference = (revision: string) => apiDelete<BrainInference>(`${MODELS}?revision=${encodeURIComponent(revision)}`)
export const checkBrainInference = (change: BrainInferenceChange) => apiPost<BrainInferenceCheck>(`${MODELS}/check`, change)

export type BrainProtocol = "openai" | "anthropic"

export type BrainRoleServer = { Protocol: "" | BrainProtocol; BaseURL: string; Model: string; KeySet: boolean }

/** One role as it is to be. Without Protocol and BaseURL it is asked of the server of the setting; an absent AccessKey keeps the stored one. */
export type BrainRole = { Protocol: BrainProtocol; BaseURL: string; Model: string; AccessKey?: string }

const role = (name: string) => `${MODELS}/roles/${encodeURIComponent(name)}`

export const setBrainRole = (name: string, value: BrainRole, Revision: string) => apiPut<BrainInference>(role(name), { ...value, Revision })
export const removeBrainRole = (name: string, revision: string) => apiDelete<BrainInference>(`${role(name)}?revision=${encodeURIComponent(revision)}`)
export const checkBrainRole = (name: string, value: BrainRole) => apiPost<BrainInferenceCheck>(`${role(name)}/check`, value)

/** What the platform itself counted: chats, tasks saved from them, failed saves by the code of the reason. */
export type BrainUsage = { ChatsSince: string | null; NewChats: number; Saved: number; Authors: number; NotSaved: { Code: number; Count: number }[] | null; Models?: BrainModelUse | null }

export const getBrainUsage = (from: string, to: string) => apiGet<BrainUsage>(`/api/brain/usage?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`)

/** One server, role and model of the period. Role "" is the main model; InputTokens includes the cached ones. */
export type BrainModelUseRow = { Endpoint: string; Role: string; Model: string; Calls: number; FailedCalls: number; CallsWithoutTokens: number; InputTokens: number; CachedInputTokens: number; OutputTokens: number; Cost: number | null; CostedCalls: number }
export type BrainModelUse = { Incomplete: boolean; ReadAt: string; Rows: BrainModelUseRow[] | null }

/** The version of the connected brain, the limits of its installation and their use; a null limit means there is none. */
export type BrainState = {
  Supported: boolean
  Version: string
  Limits: { ChatsPerSubject: number | null; AwakePerSubject: number | null; Awake: number | null; DiskBytes: number | null; DiskBytesPerChat: number | null; SleepAfterSeconds: number | null; RemoveAfterSeconds: number | null; StatisticsKeptSeconds: number | null }
  Usage: { ChatsAwake: number; ChatsAsleep: number; DiskBytes: number }
}
export const getBrainState = () => apiGet<BrainState>("/api/brain/state")

/** When what is known about solving goes to Cyber Brain, by where it comes from ("events"). */
export type StatsMode = "off" | "final" | "continuous"

export type StatsDefaults = { Sources: { Source: string; Mode: StatsMode }[] | null }

const STATS = "/api/admin/assistant/statistics"

export const getStatsDefaults = () => apiGet<StatsDefaults>(STATS)
export const setStatsDefault = (source: string, Mode: StatsMode) => apiPut<void>(`${STATS}/defaults/${encodeURIComponent(source)}`, { Mode })
