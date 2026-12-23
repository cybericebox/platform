"use client"

import React, { useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { fieldErrorMessage } from "@/components/ui/form-error"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { apiDelete, ApiError } from "@/api/client"
import { REAUTH_REQUIRED } from "@/api/secondFactor"
import { redirectToSignInAgain } from "@/lib/auth"
import { startGoogleLink } from "@/api/googleLink"

import type { Account } from "./types"
import { extractError } from "./ProfileTab"
import { ReauthPasswordField } from "./ReauthPasswordField"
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
  const [passwordError, setPasswordError] = useTextState()
  const [connectPasswordError, setConnectPasswordError] = useTextState()
  const [password, setPassword] = useState("")
  const [connectOpen, setConnectOpen] = useState(false)
  const [connectError, setConnectError] = useTextState()
  const [connectPassword, setConnectPassword] = useState("")
  const [isConnecting, setIsConnecting] = useState(false)

  const hasGoogle = account.Providers.includes("google")
  // Without a password Google is the only way in: the backend refuses too.
  const onlyMethod = !account.HasPassword && account.Providers.length <= 1

  const unlink = async () => {
    setErrorMsg(null)
    setConfirmError(null)
    setPasswordError(null)
    setIsBusy(true)
    try {
      await apiDelete(
        "/api/auth/google/link",
        undefined,
        undefined,
        account.HasPassword ? { CurrentPassword: password } : undefined
      )
      setPassword("")
      setConfirmOpen(false)
      onUpdated()
      toast.success(() => t("profile.connections.unlinked"))
    } catch (err) {
      // 4xx lockout-guard (last login method) surfaces here — show, don't crash.
      const fieldError = account.HasPassword ? fieldErrorMessage(err, [20410]) : null
      if (fieldError) setPasswordError(fieldError)
      else setConfirmError(() => extractError(err))
    } finally {
      setIsBusy(false)
    }
  }

  // The backend confirms the owner first, then returns the Google URL; it sets the OAuth cookies and the
  // callback returns to /profile.
  const connect = async () => {
    setErrorMsg(null)
    setEmailMismatch(false)
    setConnectError(null)
    setConnectPasswordError(null)
    setIsConnecting(true)
    try {
      const url = await startGoogleLink(account.HasPassword ? connectPassword : undefined)
      window.location.href = url
    } catch (err) {
      // An account without a password whose sign-in is old: sign in again and come back here (the button stays busy).
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) { redirectToSignInAgain(err.signInUrl, window.location.href); return }
      // A wrong password stays in the dialog.
      const fieldError = account.HasPassword ? fieldErrorMessage(err, [20410]) : null
      if (fieldError) setConnectPasswordError(fieldError)
      else if (account.HasPassword) setConnectError(() => extractError(err))
      else setErrorMsg(() => extractError(err))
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
          onClick={() => { setConfirmError(null); setPasswordError(null); setPassword(""); setConfirmOpen(true) }}
          disabled={isBusy || onlyMethod}
          aria-describedby={onlyMethod ? "unlink-only-method" : undefined}
        >
          {t("profile.connections.unlink")}
        </Button>
      ) : (
        <Button
          variant="outline"
          aria-describedby={emailMismatch ? "connect-google-mismatch" : undefined}
          busy={isConnecting && !account.HasPassword}
          busyLabel={t("common.busy.connecting")}
          disabled={isConnecting}
          onClick={() => {
            if (account.HasPassword) {
              setConnectError(null)
              setConnectPasswordError(null)
              setConnectPassword("")
              setConnectOpen(true)
            } else {
              void connect()
            }
          }}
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
          open={connectOpen}
          onCancel={() => setConnectOpen(false)}
          busy={isConnecting}
          busyLabel={t("common.busy.connecting")}
          disabled={!connectPassword}
          error={connectError}
          title={t("profile.connections.connectTitle")}
          description={t("profile.connections.connectBody")}
          confirmLabel={t("profile.connections.connect")}
          onConfirm={() => void connect()}
        >
          <ReauthPasswordField
            id="connect-google-password"
            hint={t("profile.connections.connectPasswordHint")}
            value={connectPassword}
            error={connectPasswordError}
            onChange={(value) => { setConnectPassword(value); setConnectPasswordError(null) }}
            disabled={isConnecting}
          />
        </ConfirmDialog>
        <ConfirmDialog
          open={confirmOpen}
          onCancel={() => setConfirmOpen(false)}
          tone="danger"
          busy={isBusy}
          busyLabel={t("common.busy.unlinking")}
          disabled={account.HasPassword && !password}
          error={confirmError}
          title={t("profile.connections.unlinkTitle")}
          description={t("profile.connections.unlinkBody")}
          confirmLabel={t("profile.connections.unlink")}
          onConfirm={() => void unlink()}
        >
          {account.HasPassword && (
            <ReauthPasswordField
              id="unlink-google-password"
              hint={t("profile.connections.unlinkPasswordHint")}
              value={password}
              error={passwordError}
              onChange={(value) => { setPassword(value); setPasswordError(null) }}
              disabled={isBusy}
            />
          )}
        </ConfirmDialog>
    </SecurityPage>
  )
}
