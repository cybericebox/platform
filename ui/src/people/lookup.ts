/** The people of the platform, for the fields where a person is added or replaced. */
import { apiGet } from "@host/api/client"

/** EmailHint is the address partly hidden; in full for who may see addresses and for who typed it. */
export type PersonHint = { ID: string; FirstName: string; LastName: string; Picture?: string; EmailHint: string }
/** Who is named: an account chosen from the search, or an address typed in full. */
export type PersonPick = { UserID: string } | { Email: string }

/** A full address: deliberately permissive, the server is the authority. */
export const FULL_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Up to 10 people by a part of the name (2 letters at least) or by the exact address. */
export async function lookupPeople(query: string): Promise<PersonHint[]> {
  return (await apiGet<{ Items: PersonHint[] | null }>(`/api/people/lookup?q=${encodeURIComponent(query)}`)).Items ?? []
}
