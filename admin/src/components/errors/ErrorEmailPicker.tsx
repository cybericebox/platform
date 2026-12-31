"use client"
import { useRef, useState } from "react"
import type { ErrorEmailRecipient } from "@/api/errorJournal"
import { listErrorCandidates, type ErrorCandidate } from "@/api/errorJournal"
import { FieldLabel } from "@/components/ui/field-label"
import { PersonField } from "@/components/people/PersonField"
import { useT } from "@/i18n/useT"

/** How a saved or added address stands; the server says who gets the errors. */
export function recipientState(user?: ErrorEmailRecipient) {
  if (user?.Status === "blocked") return "blocked"
  if (user?.Eligible) return "ready"
  if (user && user.SeesErrors === false && user.Status !== "unavailable") return "noRight"
  return "pending"
}

const fullName = (person: ErrorCandidate) => `${person.FirstName ?? ""} ${person.LastName ?? ""}`.trim()

/** One more recipient: the shared person search over the people who may view errors, found by the server. */
export function ErrorEmailPicker({ selected, onSelect }: { selected: string[]; onSelect: (email: string, recipient: ErrorEmailRecipient) => void }) {
  const t = useT()
  // The field starts empty again after every choice.
  const [round, setRound] = useState(0)
  const found = useRef(new Map<string, ErrorCandidate>())
  const source = {
    find: async (query: string) => {
      const page = await listErrorCandidates(query)
      const free = (page.Items ?? []).filter((person) => !selected.some((email) => email.toLowerCase() === person.Email.toLowerCase()))
      for (const person of free) found.current.set(person.UserID, person)
      return free.map((person) => ({ ID: person.UserID, Name: fullName(person) || person.Email, Email: person.Email }))
    },
    placeholder: t("admin.errors.settings.searchRecipient"), found: t("admin.errors.settings.searchRecipient"),
    nobody: t("ui.person.nobody"), failed: t("ui.person.failed"), other: t("ui.person.other"),
  }
  return <div className="space-y-1">
    <FieldLabel htmlFor="error-recipient" help={t("admin.errors.settings.selectHelp")}>{t("admin.errors.settings.addEmail")}</FieldLabel>
    <PersonField key={round} id="error-recipient" source={source} onChange={(pick) => {
      const person = pick && "UserID" in pick ? found.current.get(pick.UserID) : undefined
      if (!person) return
      onSelect(person.Email, { Email: person.Email, UserID: person.UserID, FirstName: person.FirstName, LastName: person.LastName, Role: "", Status: "active", EmailConfirmed: true, Eligible: true, SeesErrors: true })
      setRound((value) => value + 1)
    }} />
  </div>
}
