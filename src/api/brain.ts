/**
 * brain.ts — the platform's connection to Cyber Brain. Full access only. The enrollment token is one-time and never comes back.
 */
import { apiDelete, apiGet, apiPost } from "@/api/client"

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
export type BrainConnectInput = { Endpoint: string; GRPCEndpoint: string; EnrollmentToken: string; CAPEM: string }

export const getBrainConnection = () => apiGet<BrainConnection>(BASE)
/** Connects, or connects again: the stored connection is replaced only when the new one works. */
export const connectBrain = (input: BrainConnectInput) => apiPost<BrainConnection>(BASE, input)
export const checkBrain = () => apiPost<BrainConnection>(`${BASE}/check`, {})
export const disconnectBrain = () => apiDelete<void>(BASE)
