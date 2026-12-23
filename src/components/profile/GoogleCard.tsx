"use client"

import React, { useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { apiDelete } from "@/api/client"
import { startGoogleLink } from "@/api/googleLink"

import type { Account } from "./types"
import { extractError } from "./ProfileTab"
import { SecurityPage, useRowInfo } from "./SecurityPage"
import { useT, useTextState } from "@/i18n/useT"

export function GoogleCard({
  account,
  linkError,
  onUpdated,
}: {
  account: Account
  /** The error code the Google link callback returned (?error=): link_failed or email_mismatch. */
  linkError: string | null
  onUpdated: () => void
}) {
  const t = useT()
  const [errorMsg, setErrorMsg] = useTextState(() =>
    linkError === "link_failed" ? () => t("profile.connections.linkFailed") : null
  )
  // Google returned an account with another address: the link takes only the account's own one.
  const [emailMismatch, setEmailMismatch] = useState(linkError === "email_mismatch")
  const [isBusy, setIsBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmError, setConfirmError] = useTextState()
  const [isConnecting, setIsConnecting] = useState(false)

  const hasGoogle = account.Providers.includes("google")
  // Without a password Google is the only way in: the backend refuses too.
  const onlyMethod = !account.HasPassword && account.Providers.length <= 1

  const unlink = async () => {
    setErrorMsg(null)
    setConfirmError(null)
    setIsBusy(true)
    try {
      await apiDelete("/api/auth/google/link")
      setConfirmOpen(false)
      onUpdated()
      toast.success(() => t("profile.connections.unlinked"))
    } catch (err) {
      // 4xx lockout-guard (last login method) surfaces here — show, don't crash.
      setConfirmError(() => extractError(err))
    } finally {
      setIsBusy(false)
    }
  }

  // The backend confirms the owner first, then returns the Google URL; it sets the OAuth cookies and the
  // callback returns to /profile.
  const connect = async () => {
    setErrorMsg(null)
    setEmailMismatch(false)
    setIsConnecting(true)
    try {
      const url = await startGoogleLink()
      // the button stays busy while the browser leaves
      window.location.href = url
    } catch (err) {
      setErrorMsg(() => extractError(err))
      setIsConnecting(false)
    }
  }

  useRowInfo("google", { state: hasGoogle ? t("profile.rows.connected") : t("profile.rows.notConnected") })

  return (
    <SecurityPage section="google" title={t("profile.rows.google")}>
      {errorMsg && (
        <Alert variant="destructive">
          <AlertDescription>{errorMsg}</AlertDescription>
        </Alert>
      )}
      <p className="text-sm text-ink">{hasGoogle ? t("profile.connections.googleConnected") : t("profile.connections.googleNotConnected")}</p>
      {hasGoogle ? (
        <Button
          variant="outline"
          onClick={() => { setConfirmError(null); setConfirmOpen(true) }}
          disabled={isBusy || onlyMethod}
          aria-describedby={onlyMethod ? "unlink-only-method" : undefined}
        >
          {t("profile.connections.unlink")}
        </Button>
      ) : (
        <Button
          variant="outline"
          aria-describedby={emailMismatch ? "connect-google-mismatch" : undefined}
          busy={isConnecting}
          busyLabel={t("common.busy.connecting")}
          onClick={() => void connect()}
        >
          {t("profile.connections.connect")}
        </Button>
      )}
      {!hasGoogle && emailMismatch && (
        <p id="connect-google-mismatch" role="alert" className="text-sm font-medium text-destructive">
          {t("profile.connections.emailMismatch", { email: account.Email })}
        </p>
      )}
      {hasGoogle && onlyMethod && (
        <p id="unlink-only-method" className="text-sm text-dim">{t("profile.connections.unlinkOnlyMethod")}</p>
      )}
        <ConfirmDialog
          open={confirmOpen}
          onCancel={() => setConfirmOpen(false)}
          tone="danger"
          busy={isBusy}
          busyLabel={t("common.busy.unlinking")}
          error={confirmError}
          title={t("profile.connections.unlinkTitle")}
          description={t("profile.connections.unlinkBody")}
          confirmLabel={t("profile.connections.unlink")}
          onConfirm={() => void unlink()}
        />
    </SecurityPage>
  )
}
