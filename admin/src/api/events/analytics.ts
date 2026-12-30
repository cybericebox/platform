/**
 * analytics.ts — read-only client for one event's analytics, the same reports the event
 * site's /manage/analytics shows. Platform admins are allowed on them: `admin` sees the
 * sections and the sensitive integrity evidence, `admin_viewer` the sections only (403 on
 * integrity). JSON PascalCase; envelope {Status,Data} unwrapped by client.ts.
 * Nothing here changes data. Two reasons make a signal: another team's flag, and a task solved without working on it.
 */
import { apiGet, ApiError } from "@/api/client"

const base = (eventID: string) => `/api/events/${encodeURIComponent(eventID)}/manage/analytics`

export type EventAnalyticsAccess = { Sections: boolean; Sensitive: boolean }

export type EventAnalyticsOverview = {
  Participants: { Registered: number; Approved: number; Pending: number; Invited: number; Active: number }
  Teams: { Total: number; Admitted: number; Incomplete: number }
  Attempts: number
  Correct: number
  Solves: number
  HintsOpened: number
  HintPoints: number
  Stands: { Creating: number; Ready: number; Failed: number }
}

export const integrityKinds = ["cross_flag", "no_work"] as const
export type IntegrityKind = (typeof integrityKinds)[number]
export const integrityLevels = ["elementary", "easy", "medium", "hard", "expert"] as const
export type IntegrityLevel = (typeof integrityLevels)[number]

export type IntegritySignal = {
  Kind: IntegrityKind
  Count: number
  /** no_work: the task was never opened (no file, no hint); the stand task had no contact with the stand. */
  NoAccess: boolean
  NoLab: boolean
  Owner: { TeamID: string; TeamName: string; ChallengeID: string; ChallengeName: string; SameTask: boolean } | null
  At: string | null
}
export type IntegrityItem = {
  TeamChallengeID: string
  TeamID: string
  TeamName: string
  ChallengeID: string
  ChallengeName: string
  Level: IntegrityLevel
  /** false: flagged before any solve (cross_flag); At is then the last suspicious submission. */
  Solved: boolean
  At: string
  Signals: IntegritySignal[]
}
export type IntegrityCounts = Record<IntegrityKind, number>
export type EventIntegrity = { Items: IntegrityItem[]; Total: number; Counts: IntegrityCounts }
export type IntegrityFilters = { signals: IntegrityKind[] }
export const defaultIntegrityFilters: IntegrityFilters = { signals: [] }

export const getEventAnalyticsAccess = (eventID: string) => apiGet<EventAnalyticsAccess>(`${base(eventID)}/access`)
export const getEventAnalyticsOverview = (eventID: string) => apiGet<EventAnalyticsOverview>(`${base(eventID)}/overview`)

function normalizeSignal(signal: IntegritySignal): IntegritySignal {
  return {
    ...signal,
    Count: signal.Count ?? 0, NoAccess: signal.NoAccess ?? false, NoLab: signal.NoLab ?? false, Owner: signal.Owner ?? null, At: signal.At ?? null,
  }
}

export async function getEventIntegrity(eventID: string, filters: IntegrityFilters = defaultIntegrityFilters): Promise<EventIntegrity> {
  const params = new URLSearchParams()
  for (const signal of filters.signals) params.append("signal", signal)
  const query = params.toString()
  const data = await apiGet<EventIntegrity>(`${base(eventID)}/integrity${query ? `?${query}` : ""}`)
  const counts = Object.fromEntries(integrityKinds.map((kind) => [kind, data.Counts?.[kind] ?? 0])) as IntegrityCounts
  return {
    Total: data.Total ?? 0,
    Counts: counts,
    Items: (data.Items ?? []).map((item) => ({
      ...item,
      Level: integrityLevels.includes(item.Level) ? item.Level : "medium",
      Solved: item.Solved ?? true,
      Signals: (item.Signals ?? []).map(normalizeSignal),
    })),
  }
}

/** The attempts journal on the event site, narrowed to the solve's team and task. */
export function integrityJournalPath(solve: { TeamID: string; ChallengeID: string }): string {
  return `/manage/attempts?${new URLSearchParams({ tab: "attempts", challengeId: solve.ChallengeID, teamId: solve.TeamID }).toString()}`
}

export type UsageSession = { StartedAt: string; EndedAt: string; Seconds: number; RxBytes: number; TxBytes: number }
export type UsageLab = { ChallengeID: string; Task: string; Surface: "vpn" | "proxy"; Attempts: number; LabInitiatedAttempts?: number; BytesIn: number; BytesOut: number; FirstAt: string | null; LastAt: string | null }
export type UsageUser = {
  UserID: string
  UserName: string
  TeamID: string
  TeamName: string
  /** The last request on the event and the last lab access (VPN or proxy); null = never. */
  LastSeenAt: string | null
  LastLabAt: string | null
  VPN: {
    /** From the last WireGuard handshake alone (at most 3 minutes old), never from traffic. */
    Online: boolean
    LastHandshakeAt: string | null
    FirstAt: string | null
    Sessions: number
    /** Online time of the period, seconds. */
    Seconds: number
    RxBytes: number
    TxBytes: number
    Recent: UsageSession[]
  }
  /** Over the whole event. */
  Proxy: { Requests: number; BytesIn: number; BytesOut: number; FirstAt: string | null; LastAt: string | null }
  Labs: UsageLab[]
}
export type EventUsage = {
  /** false: the event has no infrastructure. */
  Available: boolean
  At: string
  Summary: {
    Users: number; OnlineNow: number; VPNUsers: number; ProxyUsers: number; Sessions: number; OnlineSeconds: number
    RxBytes: number; TxBytes: number; ProxyRequests: number; ProxyBytes: number
  }
  Users: UsageUser[]
}

/** "Usage": per participant VPN connection state and VPN / web proxy use. Counts and times only. */
export async function getEventAnalyticsUsage(eventID: string): Promise<EventUsage> {
  const data = await apiGet<EventUsage>(`${base(eventID)}/usage`)
  return {
    ...data,
    Users: (data.Users ?? []).map((user) => ({
      ...user,
      VPN: { ...user.VPN, Recent: user.VPN.Recent ?? [] },
      Labs: (user.Labs ?? []).map((lab) => ({ ...lab, LabInitiatedAttempts: lab.LabInitiatedAttempts ?? 0 })),
    })),
  }
}

export const usageExportPath = (eventID: string) => `${base(eventID)}/usage/export.csv`

export const isForbidden = (error: unknown) => error instanceof ApiError && error.status === 403
