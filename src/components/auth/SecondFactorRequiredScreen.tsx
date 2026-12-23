"use client"

import { appPath } from "@/lib/language"
import React, { useCallback, useEffect, useRef, useState } from "react"
import { Copy } from "lucide-react"

import { apiGet, ApiError } from "@/api/client"
import {
  REAUTH_REQUIRED,
  TOTP_CODE_USED,
  TOTP_INVALID_CODE,
  TOTP_SECRET_CHANGED,
  WRONG_PASSWORD,
  beginTotp,
  finishTotpFactor,
  getSecondFactorStatus,
  registerPasskeyFactor,
  type FactorResult,
  type PendingFactor,
  type SecondFactorStatus,
  type TotpEnrolment,
} from "@/api/secondFactor"
import { KeyGroups } from "@/components/KeyGroups"
import { QrCode } from "@/components/QrCode"
import { ReauthPasswordField } from "@/components/profile/ReauthPasswordField"
import { RecoveryCodesDialog } from "@/components/profile/RecoveryCodesDialog"
import { Button } from "@/components/ui/button"
import { FormError, fieldErrorMessage } from "@/components/ui/form-error"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"

import { redirectToSignInAgain, safeReturnTo, type Me } from "@/lib/auth"
import { isPasskeyDismissed, passkeysSupported } from "@/lib/passkey"
import { cleanTotpCode, TOTP_DIGITS } from "@/lib/stepUp"
import { useUrlParams } from "@/lib/useUrlParams"
import { AuthLayout } from "./AuthLayout"
import { AuthDivider, AuthHeading, AuthPane, inlineLinkClass } from "./parts"
import { SecondFactorPending } from "./SecondFactorPending"
import { useT, useTextState } from "@/i18n/useT"

const NAME_MAX = 64

type Loaded = { status: SecondFactorStatus; email: string }

/**
 * /second-factor?return_to=: the forced enrolment of a platform super administrator (backend answers 403
 * SECOND_FACTOR_ENROLMENT_REQUIRED everywhere else until one factor is confirmed). Sign-in and any such answer land here.
 * The person sets up an authenticator app (QR code and its first code) or a passkey, saves the 10 recovery codes the first
 * factor returns (shown once), and continues to return_to (same guard as every auth page: our sites only, else the profile).
 */
export function SecondFactorRequiredScreen() {
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? ""
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [leaving, setLeaving] = useState(false)

  const leave = useCallback(() => {
    // The loader stays while the browser navigates.
    setLeaving(true)
    window.location.assign(safeReturnTo(returnTo || undefined))
  }, [returnTo])

  const load = useCallback(async () => {
    try {
      // without a session the api client goes to sign-in and comes back here
      const [status, me] = await Promise.all([getSecondFactorStatus(), apiGet<Me>("/api/auth/me")])
      // nothing to enrol (a factor exists, or the account is no super administrator): straight on
      if (!status.EnrolmentRequired && !status.Pending) { leave(); return }
      setPending(status.Pending ?? null)
      setData({ status, email: me.Email })
      setLoadError(null)
    } catch (err) {
      setLoadError(err)
    }
  }, [leave])
  // wait for the URL (return_to) before the first read: leaving needs it
  useEffect(() => { if (params !== null) void load() }, [params === null, load]) // eslint-disable-line @eslint-react/exhaustive-deps

  // The first factor waits for the mail link (super administrators): the "check your mailbox" step.
  const [pending, setPending] = useState<PendingFactor | null>(null)
  const [restartNote, setRestartNote] = useTextState()
  const restart = useCallback((note?: () => string) => { setPending(null); setRestartNote(note ?? null) }, [setRestartNote])
  const hasPassword = data?.status.HasPassword !== false

  const [password, setPassword] = useState("")
  const [passwordError, setPasswordError] = useTextState()

  // -- authenticator app --------------------------------------------------------------------------------------------
  const [totpBusy, setTotpBusy] = useState(false)
  const [totpError, setTotpError] = useTextState()
  const [enrolment, setEnrolment] = useState<TotpEnrolment | null>(null)
  const [code, setCode] = useState("")
  const [codeError, setCodeError] = useTextState()
  const [scanError, setScanError] = useTextState()
  const [scanBusy, setScanBusy] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)
  useEffect(() => { if (enrolment) codeRef.current?.focus() }, [enrolment])

  // -- passkey ------------------------------------------------------------------------------------------------------
  const supported = passkeysSupported()
  const [name, setName] = useState("")
  const [nameError, setNameError] = useTextState()
  const [passkeyBusy, setPasskeyBusy] = useState(false)
  const [passkeyError, setPasskeyError] = useTextState()

  // The recovery codes of the first factor: the screen goes on only after the person confirms they are saved.
  const [codes, setCodes] = useState<string[] | null>(null)
  const busy = totpBusy || passkeyBusy || scanBusy

  // A stale sign-in goes to sign-in and back; a wrong password stays beside its field; the rest belongs to the action.
  const fail = (err: unknown, setForm: (make: () => string) => void) => {
    if (err instanceof ApiError && err.code === REAUTH_REQUIRED) { redirectToSignInAgain(err.signInUrl, window.location.href); return }
    const message = fieldErrorMessage(err, [WRONG_PASSWORD])
    if (message) setPasswordError(message)
    else setForm(() => localizedError(err))
  }
  const factorAdded = (result: FactorResult) => {
    setRestartNote(null)
    if (result.Pending) setPending(result.Pending)
    else if (result.RecoveryCodes.length > 0) setCodes(result.RecoveryCodes)
    else leave()
  }

  const startTotp = async () => {
    setTotpBusy(true)
    setTotpError(null)
    setPasswordError(null)
    try {
      const next = await beginTotp(hasPassword ? password || undefined : undefined)
      setCode("")
      setCodeError(null)
      setScanError(null)
      setEnrolment(next)
    } catch (err) {
      fail(err, setTotpError)
    } finally {
      setTotpBusy(false)
    }
  }

  const finishScan = async () => {
    if (code.length !== TOTP_DIGITS) { setCodeError(() => t("validation.totpCode")); return }
    setScanBusy(true)
    setScanError(null)
    setCodeError(null)
    try {
      const result = await finishTotpFactor(code)
      setEnrolment(null)
      setCode("")
      factorAdded(result)
    } catch (err) {
      if (err instanceof ApiError && err.code === TOTP_SECRET_CHANGED) {
        setEnrolment(null)
        setCode("")
        setRestartNote(() => t("secondFactorRequired.secretChanged"))
        return
      }
      const message = fieldErrorMessage(err, [TOTP_INVALID_CODE, TOTP_CODE_USED])
      if (message) setCodeError(message)
      else setScanError(() => localizedError(err))
    } finally {
      setScanBusy(false)
    }
  }

  const copySecret = async () => {
    if (!enrolment) return
    try {
      await navigator.clipboard.writeText(enrolment.Secret)
      toast.success(() => t("totp.secretCopied"))
    } catch {
      toast.error(() => localizedError(null))
    }
  }

  const addPasskey = async () => {
    const trimmed = name.trim()
    if (!trimmed) { setNameError(() => t("validation.required")); return }
    setPasskeyBusy(true)
    setPasskeyError(null)
    setPasswordError(null)
    setNameError(null)
    try {
      factorAdded(await registerPasskeyFactor(trimmed, hasPassword ? password || undefined : undefined))
    } catch (err) {
      if (isPasskeyDismissed(err)) setPasskeyError(() => t("profile.passkeys.cancelled"))
      else fail(err, setPasskeyError)
    } finally {
      setPasskeyBusy(false)
    }
  }

  const heading = pending
    ? <AuthHeading title={t("secondFactorRequired.pendingTitle")} />
    : <AuthHeading title={t("secondFactorRequired.title")} subtitle={t("secondFactorRequired.subtitle")} />

  return (
    <AuthLayout variant="signin">
      <AuthPane>
        {heading}
        <div className="min-h-40">
          {leaving || (data === null && !loadError) ? (
            <LoadingArea label={t("common.loading")} />
          ) : data === null ? (
            <LoadError message={t("secondFactorRequired.loadError")} error={loadError} onRetry={() => { setLoadError(null); void load() }} />
          ) : pending ? (
            <SecondFactorPending
              pending={pending}
              onChange={setPending}
              onActive={leave}
              onGone={() => restart(() => t("secondFactorRequired.pendingGone"))}
              onRestart={restart}
            />
          ) : enrolment ? (
            <form className="flex flex-col gap-4" noValidate onSubmit={(event) => { event.preventDefault(); if (!scanBusy) void finishScan() }}>
              <div>
                <h2 className="text-base font-semibold">{t("totp.scanTitle")}</h2>
                <p className="mt-1 text-sm text-dim">{t("totp.scanBody")}</p>
              </div>
              <div className="flex justify-center">
                <QrCode
                  value={enrolment.URI}
                  label={t("totp.qrLabel")}
                  className="rounded-md border"
                  fallback={<p className="text-sm text-dim">{t("totp.qrUnavailable")}</p>}
                />
              </div>
              <div className="space-y-2">
                <p className="text-sm text-dim">{t("totp.manual")}</p>
                <div className="flex items-center gap-2">
                  <div className="min-w-0 flex-1"><KeyGroups secret={enrolment.Secret} /></div>
                  <Button type="button" variant="outline" size="sm" aria-label={t("totp.copySecret")} onClick={() => void copySecret()}>
                    <Copy aria-hidden="true" />
                  </Button>
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="second-factor-code">{t("totp.code")}</Label>
                <Input
                  ref={codeRef}
                  id="second-factor-code"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  className="font-mono tracking-[0.2em]"
                  value={code}
                  disabled={scanBusy}
                  aria-invalid={Boolean(codeError)}
                  aria-describedby={codeError ? "second-factor-code-error" : undefined}
                  onChange={(e) => { setCode(cleanTotpCode(e.target.value)); setCodeError(null) }}
                />
                {codeError && <p id="second-factor-code-error" role="alert" className="text-xs font-medium text-destructive">{codeError}</p>}
              </div>
              <FormError message={scanError} />
              <Button type="submit" className="w-full" busy={scanBusy} busyLabel={t("common.busy.checking")} disabled={code.length !== TOTP_DIGITS}>
                {t("totp.confirm")}
              </Button>
              <Button type="button" variant="outline" className="w-full" disabled={scanBusy} onClick={() => { setEnrolment(null); setCode(""); setCodeError(null); setScanError(null) }}>
                {t("secondFactorRequired.back")}
              </Button>
            </form>
          ) : (
            <div className="flex flex-col gap-4">
              {restartNote && <FormError message={restartNote} />}
              {hasPassword && (
                <ReauthPasswordField
                  id="second-factor-password"
                  hint={t("secondFactorRequired.passwordHint")}
                  value={password}
                  error={passwordError}
                  disabled={busy}
                  onChange={(value) => { setPassword(value); setPasswordError(null) }}
                />
              )}
              <div className="space-y-2">
                <Button type="button" className="w-full" busy={totpBusy} busyLabel={t("common.busy.preparingSetup")} disabled={busy} onClick={() => void startTotp()}>
                  {t("secondFactorRequired.totpStart")}
                </Button>
                {totpError && <FormError message={totpError} />}
              </div>
              <AuthDivider label={t("secondFactorRequired.or")} />
              {supported ? (
                <form className="space-y-2" noValidate onSubmit={(event) => { event.preventDefault(); if (!busy) void addPasskey() }}>
                  <Label htmlFor="second-factor-passkey-name">{t("profile.passkeys.name")}</Label>
                  <Input
                    id="second-factor-passkey-name"
                    value={name}
                    maxLength={NAME_MAX}
                    placeholder={t("profile.passkeys.namePlaceholder")}
                    disabled={busy}
                    aria-invalid={Boolean(nameError)}
                    aria-describedby={nameError ? "second-factor-passkey-name-error" : undefined}
                    onChange={(e) => { setName(e.target.value); setNameError(null) }}
                  />
                  {nameError && <p id="second-factor-passkey-name-error" role="alert" className="text-xs font-medium text-destructive">{nameError}</p>}
                  <Button type="submit" variant="outline" className="w-full" busy={passkeyBusy} busyLabel={t("common.busy.adding")} disabled={busy}>
                    {t("profile.passkeys.add")}
                  </Button>
                  {passkeyError && <FormError message={passkeyError} />}
                </form>
              ) : (
                <p className="text-sm text-dim">{t("profile.passkeys.unsupported")}</p>
              )}
            </div>
          )}
        </div>
        {/* the open sign-out route: a person who cannot enrol now can leave */}
        <p className="mt-1 flex justify-center text-xs text-dim">
          <a href={appPath("/sign-out/")} className={inlineLinkClass}>{t("signOut.confirm")}</a>
        </p>
        <RecoveryCodesDialog codes={codes} email={data?.email ?? ""} onDone={() => { setCodes(null); leave() }} />
      </AuthPane>
    </AuthLayout>
  )
}
