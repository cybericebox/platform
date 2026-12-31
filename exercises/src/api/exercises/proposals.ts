/**
 * proposals.ts — opening a module of the catalogue to all events, after a check.
 *
 * GET  /api/exercises/:id/sharing (the module's owner and who decides);
 * POST /api/exercises/:id/proposals {Note} (the owner, a published version);
 * GET  /api/exercises/proposals?status=, /proposals/:pid/changes;
 * POST /api/exercises/proposals/:pid/approve {Note?} | return {Note} | reject {Note} | withdraw;
 * DELETE /api/exercises/:id/sharing/all-events.
 */
import { apiDelete, apiGet, apiPost } from "@/api/client"

const BASE = "/api/exercises"

export type ProposalStatus = "pending" | "approved" | "returned" | "rejected" | "withdrawn"
export const PROPOSAL_STATUSES: ProposalStatus[] = ["pending", "approved", "returned", "rejected", "withdrawn"]

export type Proposal = {
  ID: string
  ExerciseID: string
  ExerciseName: string
  Status: ProposalStatus
  VersionID: string
  Version: number
  /** When that version was published, when the server says it. */
  VersionAt?: string | null
  /** False on a waiting offer: the person may not accept it (their own). */
  CanAccept?: boolean
  Note: string
  ProposedByName: string
  ProposedAt: string
  DecidedAt: string | null
  DecidedByName: string
  DecisionNote: string
}

type RawProposal = Partial<Proposal> & { ID: string }

export function normalizeProposal(raw: RawProposal): Proposal {
  return {
    ID: raw.ID,
    ExerciseID: raw.ExerciseID ?? "",
    ExerciseName: raw.ExerciseName ?? "",
    Status: raw.Status ?? "pending",
    VersionID: raw.VersionID ?? "",
    Version: raw.Version ?? 0,
    VersionAt: raw.VersionAt ?? null,
    CanAccept: raw.CanAccept ?? false,
    Note: raw.Note ?? "",
    ProposedByName: raw.ProposedByName ?? "",
    ProposedAt: raw.ProposedAt ?? "",
    DecidedAt: raw.DecidedAt ?? null,
    DecidedByName: raw.DecidedByName ?? "",
    DecisionNote: raw.DecisionNote ?? "",
  }
}

export type Sharing = {
  /** Set while every event may take the module: the accepted version, and whether a newer one is published. */
  AllEvents: { VersionID: string; Version: number; VersionAt?: string | null; AcceptedAt: string; LatestVersion: number; LatestVersionAt?: string | null; Behind: boolean } | null
  Open: Proposal | null
  /** Newest first. */
  History: Proposal[]
  CanPropose: boolean
  CanWithdraw: boolean
  CanTakeBack: boolean
}

export async function getSharing(exerciseId: string): Promise<Sharing> {
  const raw = await apiGet<Partial<Sharing>>(`${BASE}/${exerciseId}/sharing`)
  return {
    AllEvents: raw.AllEvents ?? null,
    Open: raw.Open ? normalizeProposal(raw.Open) : null,
    History: (raw.History ?? []).map(normalizeProposal),
    CanPropose: Boolean(raw.CanPropose),
    CanWithdraw: Boolean(raw.CanWithdraw),
    CanTakeBack: Boolean(raw.CanTakeBack),
  }
}

export async function proposeExercise(exerciseId: string, note: string): Promise<Proposal> {
  return normalizeProposal(await apiPost<RawProposal>(`${BASE}/${exerciseId}/proposals`, { Note: note.trim() }))
}

export async function listProposals(status: ProposalStatus = "pending"): Promise<Proposal[]> {
  const raw = await apiGet<RawProposal[] | null>(`${BASE}/proposals?${new URLSearchParams({ status })}`)
  return (raw ?? []).map(normalizeProposal)
}

export type ChangeKind = "added" | "removed" | "changed"
export type ProposalChanges = {
  /** Null when the module was never accepted before. */
  Base: { VersionID: string; Version: number } | null
  Proposed: { VersionID: string; Version: number }
  Card: string[]
  Tasks: { Name: string; Change: ChangeKind; Fields: string[] }[]
  Stand: { Changed: boolean; Devices: { Name: string; Change: ChangeKind }[] }
}

export async function getProposalChanges(proposalId: string): Promise<ProposalChanges> {
  const raw = await apiGet<Partial<ProposalChanges>>(`${BASE}/proposals/${proposalId}/changes`)
  return {
    Base: raw.Base ?? null,
    Proposed: raw.Proposed ?? { VersionID: "", Version: 0 },
    Card: raw.Card ?? [],
    Tasks: (raw.Tasks ?? []).map((task) => ({ ...task, Fields: task.Fields ?? [] })),
    Stand: { Changed: Boolean(raw.Stand?.Changed), Devices: raw.Stand?.Devices ?? [] },
  }
}

export type Decision = "approve" | "return" | "reject"

export async function decideProposal(proposalId: string, decision: Decision, note: string): Promise<Proposal> {
  const text = note.trim()
  return normalizeProposal(await apiPost<RawProposal>(`${BASE}/proposals/${proposalId}/${decision}`, text ? { Note: text } : {}))
}

export async function withdrawProposal(proposalId: string): Promise<void> {
  await apiPost(`${BASE}/proposals/${proposalId}/withdraw`, {})
}

/** The author closes without words; who decides says why, and the author is told. */
export async function takeBackFromAllEvents(exerciseId: string, reason?: string): Promise<void> {
  const note = reason?.trim()
  const url = `${BASE}/${exerciseId}/sharing/all-events`
  await (note ? apiDelete(url, { body: JSON.stringify({ Note: note }) }) : apiDelete(url))
}
