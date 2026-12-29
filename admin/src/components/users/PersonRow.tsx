"use client"

import { useEffect, useState } from "react"
import Link from "next/link"
import { apiGet } from "@/api/client"
import type { OffsetPage } from "@/api/pagination"
import { Avatar } from "@/components/ui/avatar"

export type Person = { ID?: string; FirstName?: string; LastName?: string; Email: string; Picture?: string }
export const personName = (person: Person) => `${person.FirstName ?? ""} ${person.LastName ?? ""}`.trim() || person.Email

/** A person as a row: the avatar, the name and the address. With a link the name leads to the person's page. */
/** `email={false}`: a table has a column of its own for the address. */
export function PersonRow({ person, link, size, email = true }: { person: Person; link?: boolean; size?: "sm" | "md"; email?: boolean }) {
  // With a column of its own for the address, a person without a name has a dash here, not the address twice.
  const full = personName(person)
  const unnamed = !email && full === person.Email
  const name = unnamed ? "—" : full
  return <span className="flex min-w-0 items-center gap-3">
    <Avatar picture={person.Picture} firstName={person.FirstName} lastName={person.LastName} email={person.Email} size={size} />
    <span className="flex min-w-0 flex-col">
      {link && person.ID ? <Link href={`/users/detail?id=${encodeURIComponent(person.ID)}`} data-overflow-tip={full} aria-label={unnamed ? full : undefined} className="truncate text-sm font-medium text-foreground hover:underline">{name}</Link>
        : <span data-overflow-tip={name} className="truncate text-sm font-medium text-foreground">{name}</span>}
      {email && full !== person.Email && <span data-overflow-tip={person.Email} className="truncate text-xs text-muted-foreground">{person.Email}</span>}
    </span>
  </span>
}

/** The account behind an address, for places the server names only by it; null until found or without the right to see people. */
export function usePersonByEmail(email: string, allowed: boolean): Person | null {
  const [found, setFound] = useState<Person | null>(null)
  useEffect(() => {
    if (!email || !allowed) return
    let active = true
    apiGet<OffsetPage<Person>>(`/api/users?search=${encodeURIComponent(email)}&page=1&pageSize=20`)
      .then((page) => { if (active) setFound(page.Items?.find((person) => person.Email.toLowerCase() === email.toLowerCase()) ?? null) })
      .catch(() => { /* the address alone stays */ })
    return () => { active = false }
  }, [email, allowed])
  return found && found.Email.toLowerCase() === email.toLowerCase() ? found : null
}
