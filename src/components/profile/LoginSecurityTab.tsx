"use client"

import React, { useCallback, useMemo, useState } from "react"

import type { Account } from "./types"
import { EmailCard } from "./EmailCard"
import { PasswordCard } from "./PasswordCard"
import { PasskeysCard } from "./PasskeysCard"
import { SecondFactorCard } from "./SecondFactorCard"
import { GoogleCard } from "./GoogleCard"
import { ROW_KEYS, SecurityRowsContext, type RowKey } from "./SecurityRow"
import { Card } from "@/components/ui/card"

// The open row is in the URL hash (#passkeys): a reload, a sign-in-again round trip and a link come back to it.
function rowFromHash(): RowKey | null {
  const hash = window.location.hash.slice(1)
  return ROW_KEYS.find((key) => key === hash) ?? null
}

function writeHash(key: RowKey | null) {
  const { pathname, search } = window.location
  window.history.replaceState(null, "", `${pathname}${search}${key ? `#${key}` : ""}`)
}

// "Sign-in and security": everything that proves who the user is, one row each, in the order of the spec: email,
// password, passkeys, two-step verification, Google. One row is open at a time. A passkey counts as a second factor,
// so a passkey change reads the status again.
export function LoginSecurityTab({
  account,
  linkError,
  focusGoogle = false,
  onUpdated,
}: {
  account: Account
  linkError: string | null
  /** The Google link callback or an old ?tab=connections link leads to the Google row. */
  focusGoogle?: boolean
  onUpdated: () => void
}) {
  const [factorsVersion, setFactorsVersion] = useState(0)
  const [open, setOpen] = useState<RowKey | null>(() => rowFromHash())
  const [busyRows, setBusyRows] = useState<ReadonlySet<RowKey>>(new Set())
  const locked = open !== null && busyRows.has(open)

  const show = useCallback((key: RowKey) => { setOpen(key); writeHash(key) }, [])
  const setBusy = useCallback((key: RowKey, busy: boolean) => {
    setBusyRows((rows) => {
      if (rows.has(key) === busy) return rows
      const next = new Set(rows)
      if (busy) next.add(key)
      else next.delete(key)
      return next
    })
  }, [])
  const rows = useMemo(() => ({
    open,
    locked,
    show,
    setBusy,
    toggle: (key: RowKey) => {
      const next = open === key ? null : key
      setOpen(next)
      writeHash(next)
    },
  }), [open, locked, show, setBusy])

  return (
    <SecurityRowsContext value={rows}>
      <Card>
        <ul className="divide-y divide-line">
          <EmailCard account={account} />
          <PasswordCard account={account} />
          <PasskeysCard account={account} onChanged={() => setFactorsVersion((v) => v + 1)} />
          <SecondFactorCard account={account} refreshKey={factorsVersion} />
          <GoogleCard account={account} linkError={linkError} focus={focusGoogle} onUpdated={onUpdated} />
        </ul>
      </Card>
    </SecurityRowsContext>
  )
}
