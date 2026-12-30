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
  Roles: string[] | null
  UpdatedAt: string | null
}
/** What to change; an absent field stays as it is. A new address or protocol needs AccessKey with it. */
export type BrainInferenceChange = {
  Protocol?: "openai" | "anthropic"
  BaseURL?: string
  AccessKey?: string
  Model?: string
  RoleModels?: Record<string, string>
  Preset?: string
}
export type BrainModelCheck = { Model: string; Problem: "" | "unreachable" | "certificate" | "key_refused" | "model_unknown" | "limit" | "not_understood" | "server_failed" | "failed" }
export type BrainInferenceCheck = { Checks: BrainModelCheck[]; Offered: string[] | null }

export const getBrainInference = () => apiGet<BrainInference>(MODELS)
export const setBrainInference = (change: BrainInferenceChange, Revision: string) => apiPut<BrainInference>(MODELS, { ...change, Revision })
export const resetBrainInference = (revision: string) => apiDelete<BrainInference>(`${MODELS}?revision=${encodeURIComponent(revision)}`)
export const checkBrainInference = (change: BrainInferenceChange) => apiPost<BrainInferenceCheck>(`${MODELS}/check`, change)
