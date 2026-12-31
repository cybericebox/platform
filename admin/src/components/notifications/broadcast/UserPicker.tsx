"use client"
import { listUsers } from "@/api/users"
import { PeopleField, type PickedPerson } from "@ui/people/PeopleField"

export type PickedUser = PickedPerson

/** The people of the platform, several of them, in the standard people field. */
export function UserPicker({ value, onChange, selection = "user", maxSelected, showSelected, side }: {
  value: PickedUser[]; onChange: (users: PickedUser[]) => void;
  selection?: "user" | "email"; maxSelected?: number; showSelected?: boolean; side?: "top" | "bottom";
}) {
  return <PeopleField value={value} onChange={onChange} maxSelected={maxSelected} showSelected={showSelected} side={side}
    keyOf={selection === "email" ? (user) => user.email.trim().toLowerCase() : undefined}
    search={async (query) => ((await listUsers({ search: query, bag: {}, page: 1, pageSize: 10, sortBy: "created", sortDir: "desc" })).Items ?? []).map((user) => {
      const email = user.Email?.trim() ?? ""
      return { id: user.ID, name: `${user.FirstName ?? ""} ${user.LastName ?? ""}`.trim() || email, email }
    })} />
}
