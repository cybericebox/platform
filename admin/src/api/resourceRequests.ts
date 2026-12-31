// One list of the requests for resources (GET /api/resource-requests): a change of an event's reservation, or bigger
// machines for a task. The person gets the kinds they may decide or watch; the decisions stay on the routes of each kind.
import { apiGet } from "@/api/client"
import type { Amount } from "@/api/resourceCalendar"

export type RequestKind = "reservation_change" | "machines"
export type RequestStatus = "pending" | "approved" | "rejected"

export type ResourceRequest = {
  ID: string
  Kind: RequestKind
  Status: RequestStatus
  SubjectType: "event" | "module"
  SubjectID: string
  SubjectName: string
  RequestedByName: string
  RequestedAt: string
  /** Null when the change asks no new size. */
  AskedCPUMillicores: number | null
  AskedMemoryBytes: number | null
  From: string | null
  To: string | null
  /** The change asks a new start or end. */
  DatesAsked: boolean
  /** Null for a decided request and when the room cannot be measured. */
  Fits: boolean | null
}

export type RequestRoom = {
  Fits: boolean
  UnplacedTeams: number
  MissingCPUMillicores: number
  MissingMemoryBytes: number
  From: string | null
  To: string | null
  Overlaps: { EventID: string | null; EventName: string; From: string; To: string; CPUMillicores: number; MemoryBytes: number }[] | null
}

export type ResourceRequestCard = ResourceRequest & {
  Reason: string
  DecisionNote: string
  DecidedByName: string
  DecidedAt: string | null
  Change: { Size: Amount | null; Dynamic: Amount | null; WindowStart: string | null; WindowEnd: string | null; CurrentSize: Amount; CurrentFrom: string; CurrentTo: string } | null
  Resources: RequestRoom | null
}

const BASE = "/api/resource-requests"
const PAGE = 200

type Page = { Items: ResourceRequest[] | null; Total: number }

/** Every request: the list is short, so search, sorting and filters are done on the page. */
export async function listResourceRequests(): Promise<ResourceRequest[]> {
  const all: ResourceRequest[] = []
  for (let page = 1; ; page++) {
    const got = await apiGet<Page>(`${BASE}?page=${page}&pageSize=${PAGE}`)
    all.push(...(got.Items ?? []))
    if ((got.Items ?? []).length === 0 || all.length >= got.Total) return all
  }
}

export const countPendingRequests = () => apiGet<Page>(`${BASE}?status=pending&pageSize=1`).then((got) => got.Total)

export const getResourceRequest = (kind: RequestKind, id: string) => apiGet<ResourceRequestCard>(`${BASE}/${kind}/${encodeURIComponent(id)}`)
