"use client"

import React, { useEffect, useRef, useState } from "react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { fieldErrorMessage } from "@/components/ui/form-error"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { apiDelete } from "@/api/client"
import { startGoogleLink } from "@/api/googleLink"
import { t } from "@/i18n/t"
import type { Account } from "./types"
import { extractError } from "./ProfileTab"
import { ReauthPasswordField } from "./ReauthPasswordField"
import { ROW_BUTTON_CLASS, SecurityRow } from "./SecurityRow"

export function GoogleCard({
  account,
  linkError,
  focus = false,
  onUpdated,
}: {
  account: Account
  /** The error code the Google link callback returned (?error=): link_failed or email_mismatch. */
  linkError: string | null
  /** Bring the row into view and focus it. */
  focus?: boolean
  onUpdated: () => void
}) {
  const [errorMsg, setErrorMsg] = useState<string | null>(() =>
    linkError === "link_failed" ? t("profile.connections.linkFailed") : null
  )
  // Google returned an account with another address: the link takes only the account's own one.
  const [emailMismatch, setEmailMismatch] = useState(linkError === "email_mismatch")
  const [isBusy, setIsBusy] = useState(false)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [confirmError, setConfirmError] = useState("")
  const [passwordError, setPasswordError] = useState<string | null>(null)
  const [connectPasswordError, setConnectPasswordError] = useState<string | null>(null)
  const [password, setPassword] = useState("")
  const [connectOpen, setConnectOpen] = useState(false)
  const [connectError, setConnectError] = useState("")
  const [connectPassword, setConnectPassword] = useState("")
  const [isConnecting, setIsConnecting] = useState(false)

  const rowRef = useRef<HTMLLIElement>(null)
  useEffect(() => {
    if (!focus && window.location.hash !== "#google") return
    rowRef.current?.focus({ preventScroll: true })
    rowRef.current?.scrollIntoView?.({ block: "nearest" })
  }, [focus])

  const hasGoogle = account.Providers.includes("google")
  // Without a password Google is the only way in: the backend refuses too.
  const onlyMethod = !account.HasPassword && account.Providers.length <= 1

  const unlink = async () => {
    setErrorMsg(null)
    setConfirmError("")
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
      toast.success(t("profile.connections.unlinked"))
    } catch (err) {
      // 4xx lockout-guard (last login method) surfaces here — show, don't crash.
      const fieldError = account.HasPassword ? fieldErrorMessage(err, [20410]) : null
      if (fieldError) setPasswordError(fieldError)
      else setConfirmError(extractError(err))
    } finally {
      setIsBusy(false)
    }
  }

  // The backend confirms the owner first, then returns the Google URL; it sets the OAuth cookies and the
  // callback returns to /profile.
  const connect = async () => {
    setErrorMsg(null)
    setEmailMismatch(false)
    setConnectError("")
    setConnectPasswordError(null)
    setIsConnecting(true)
    try {
      const url = await startGoogleLink(account.HasPassword ? connectPassword : undefined)
      window.location.href = url
    } catch (err) {
      // A wrong password stays in the dialog; the "sign in again" answer of a password-less account shows here.
      const fieldError = account.HasPassword ? fieldErrorMessage(err, [20410]) : null
      if (fieldError) setConnectPasswordError(fieldError)
      else if (account.HasPassword) setConnectError(extractError(err))
      else setErrorMsg(extractError(err))
      setIsConnecting(false)
    }
  }

  return (
    <>
    <SecurityRow
      ref={rowRef}
      rowKey="google"
      title={t("profile.rows.google")}
      state={
        hasGoogle && onlyMethod
          ? <span id="unlink-only-method">{t("profile.connections.unlinkOnlyMethod")}</span>
          : hasGoogle ? t("profile.rows.connected") : t("profile.rows.notConnected")
      }
      action={
        hasGoogle ? (
          <Button
            variant="outline"
            size="sm"
            className={ROW_BUTTON_CLASS}
            aria-label={t("profile.rows.unlinkGoogle")}
            onClick={() => { setConfirmError(""); setPasswordError(null); setPassword(""); setConfirmOpen(true) }}
            disabled={isBusy || onlyMethod}
            aria-describedby={onlyMethod ? "unlink-only-method" : undefined}
          >
            {t("profile.connections.unlink")}
          </Button>
        ) : (
          <Button
            variant="outline"
            size="sm"
            className={ROW_BUTTON_CLASS}
            aria-label={isConnecting && !account.HasPassword ? undefined : t("profile.connections.connect")}
            aria-describedby={emailMismatch ? "connect-google-mismatch" : undefined}
            busy={isConnecting && !account.HasPassword}
            busyLabel={t("common.busy.connecting")}
            disabled={isConnecting}
            onClick={() => {
              if (account.HasPassword) {
                setConnectError("")
                setConnectPasswordError(null)
                setConnectPassword("")
                setConnectOpen(true)
              } else {
                void connect()
              }
            }}
          >
            {t("profile.rows.connect")}
          </Button>
        )
      }
      note={
        <>
          {errorMsg && (
            <Alert variant="destructive" className="mt-3">
              <AlertDescription>{errorMsg}</AlertDescription>
            </Alert>
          )}
          {!hasGoogle && emailMismatch && (
            <p id="connect-google-mismatch" role="alert" className="mt-3 text-sm font-medium text-destructive">
              {t("profile.connections.emailMismatch", { email: account.Email })}
            </p>
          )}
        </>
      }
    />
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
    </>
  )
}
