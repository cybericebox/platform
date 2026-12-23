"use client"

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { ChevronRight, KeyRound, Link2, ListOrdered, Lock, Mail, MonitorSmartphone, ShieldCheck, type LucideIcon } from "lucide-react"

import type { Account } from "./types"
import { EmailCard } from "./EmailCard"
import { PasswordCard } from "./PasswordCard"
import { PasskeysCard } from "./PasskeysCard"
import { SecondFactorCard } from "./SecondFactorCard"
import { GoogleCard } from "./GoogleCard"
import { SessionsTab } from "./SessionsTab"
import { SecurityContext, titleId, type RowInfo, type Section, type Tone } from "./SecurityPage"
import { Card } from "@/components/ui/card"
import { Spinner } from "@/components/ui/spinner"

import { useT } from "@/i18n/useT"

const ROWS: Record<Section, { title: string; icon: LucideIcon }> = {
  email: { title: "profile.account.title", icon: Mail },
  password: { title: "profile.security.title", icon: Lock },
  passkeys: { title: "profile.passkeys.title", icon: KeyRound },
  google: { title: "profile.rows.google", icon: Link2 },
  "two-step": { title: "secondFactor.title", icon: ShieldCheck },
  recovery: { title: "recoveryCodes.title", icon: ListOrdered },
  sessions: { title: "profile.sessions.title", icon: MonitorSmartphone },
}

const GROUPS: { title: string; rows: Section[] }[] = [
  { title: "profile.rows.groupSignIn", rows: ["email", "password", "passkeys", "google"] },
  { title: "profile.rows.groupProtection", rows: ["two-step", "recovery"] },
  { title: "profile.rows.groupDevices", rows: ["sessions"] },
]

const TONE: Record<Tone, string> = { warn: "text-warn", ok: "text-ok", danger: "text-danger" }

const rowLinkId = (key: Section) => `security-row-${key}`

function Row({ section, info, onOpen }: { section: Section; info: RowInfo | undefined; onOpen: (key: Section) => void }) {
  const t = useT()
  const { title, icon: Icon } = ROWS[section]
  return (
    <li>
      <a
        id={rowLinkId(section)}
        href={`?tab=security&section=${section}`}
        onClick={(event) => {
          // a new tab or window stays the browser's business
          if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
          event.preventDefault()
          onOpen(section)
        }}
        className="flex min-h-14 items-center gap-3 px-4 py-2 transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-action sm:px-5"
      >
        <Icon className="h-4 w-4 shrink-0 text-dim" aria-hidden="true" />
        <span className="min-w-0 flex-1">
          <span className="block text-sm font-medium text-ink">{t(title)}</span>
          <span className="flex min-h-4 flex-wrap items-center gap-x-2 text-xs text-dim [overflow-wrap:anywhere]">
            {info?.state === undefined ? <Spinner size="sm" className="h-4" /> : (
              <>
                <span className={info.tone && TONE[info.tone]}>{info.state}</span>
                {info.note && <span className={info.noteTone && TONE[info.noteTone]}>{info.note}</span>}
              </>
            )}
          </span>
        </span>
        <ChevronRight className="h-4 w-4 shrink-0 text-faint" aria-hidden="true" />
      </a>
    </li>
  )
}

// "Sign-in and security": short lists of points (?tab=security), and a page for each (&section=). A passkey counts as
// a second factor, so a passkey change reads the status again.
export function LoginSecurityTab({
  account,
  linkError,
  section,
  onOpen,
  onBack,
  onUpdated,
}: {
  account: Account
  linkError: string | null
  /** The open page; null shows the list. */
  section: Section | null
  onOpen: (key: Section, mode?: "replace") => void
  onBack: () => void
  onUpdated: () => void
}) {
  const t = useT()
  const [factorsVersion, setFactorsVersion] = useState(0)
  const [info, setInfo] = useState<Partial<Record<Section, RowInfo>>>({})

  const report = useCallback((key: Section, next: RowInfo) => {
    setInfo((all) => {
      const prev = all[key]
      const same = prev && prev.state === next.state && prev.tone === next.tone && prev.note === next.note && prev.noteTone === next.noteTone && prev.absent === next.absent
      return same ? all : { ...all, [key]: next }
    })
  }, [])

  const latestRef = useRef({ section, onOpen, onBack })
  useEffect(() => { latestRef.current = { section, onOpen, onBack } })
  const back = useCallback(() => latestRef.current.onBack(), [])
  const open = useCallback((key: Section) => latestRef.current.onOpen(key), [])
  const recover = useCallback(() => {
    if (latestRef.current.section === null) latestRef.current.onOpen("two-step", "replace")
  }, [])
  const security = useMemo(() => ({ active: section, report, back, open, recover }), [section, report, back, open, recover])

  // An opened page takes the focus to its title; going back returns it to the row.
  const previousRef = useRef<Section | null>(null)
  useEffect(() => {
    if (section) document.getElementById(titleId(section))?.focus()
    else if (previousRef.current) document.getElementById(rowLinkId(previousRef.current))?.focus()
    previousRef.current = section
  }, [section])

  return (
    <SecurityContext value={security}>
      <div className="space-y-4" hidden={section !== null}>
        {GROUPS.map((group) => (
          <section key={group.title} aria-label={t(group.title)}>
            <h2 className="mb-1.5 px-1 text-xs font-medium text-dim">{t(group.title)}</h2>
            <Card className="overflow-hidden">
              <ul className="divide-y divide-line">
                {group.rows.filter((key) => !(key === "recovery" && info.recovery?.absent !== false)).map((key) => (
                  <Row key={key} section={key} info={info[key]} onOpen={onOpen} />
                ))}
              </ul>
            </Card>
          </section>
        ))}
      </div>
      <EmailCard account={account} />
      <PasswordCard account={account} />
      <PasskeysCard account={account} onChanged={() => setFactorsVersion((v) => v + 1)} />
      <GoogleCard account={account} linkError={linkError} onUpdated={onUpdated} />
      <SecondFactorCard account={account} refreshKey={factorsVersion} />
      <SessionsTab />
    </SecurityContext>
  )
}
