// The reads of the shared components on an event site: the session cookie, the answer's Data. The server decides what an
// organiser may read (the lookup of people; the search of all users stays the platform's, no page of an event asks it).
import { manageApiError } from "@/api/manage"
import { requireApiOrigin } from "@/utils/origins"

export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${requireApiOrigin()}${path}`, { credentials: "include", cache: "no-store", headers: { Accept: "application/json" } })
  if (!response.ok) throw await manageApiError(response)
  return ((await response.json()) as { Data: T }).Data
}
