"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"
import { Copy, Trash2 } from "lucide-react"

import { ApiError } from "@/api/client"
import {
  REAUTH_REQUIRED,
  STEP_UP_REQUIRED,
  TOTP_CODE_USED,
  TOTP_INVALID_CODE,
  beginTotp,
  enrolmentUrl,
  finishTotpFactor,
  getSecondFactorStatus,
  regenerateRecoveryCodes,
  removeTotp,
  stepUp,
  type ConfirmMethod,
  type SecondFactorStatus,
  type TotpEnrolment,
} from "@/api/secondFactor"
import { KeyGroups } from "@/components/KeyGroups"
import { QrCode } from "@/components/QrCode"
import { Alert, AlertDescription } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { fieldErrorMessage } from "@/components/ui/form-error"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"

import { redirectToSignInAgain } from "@/lib/auth"
import { inlineLinkClass } from "@/components/auth/parts"
import { isPasskeyDismissed, passkeysSupported } from "@/lib/passkey"
import { cleanTotpCode, confirmMethods, factorStepUpFresh, TOTP_DIGITS } from "@/lib/stepUp"
import { RecoveryCodesDialog } from "./RecoveryCodesDialog"
import { ConfirmFields, confirmErrorPlace, useConfirmForm, type ConfirmForm } from "./StepUpFields"
import type { Account } from "./types"
import { SecurityPage, useRowInfo, useSecurity } from "./SecurityPage"
import { useT, useTextState } from "@/i18n/useT"

const STEP_UP_WINDOW_MS = 5 * 60_000
const RECOVERY_CODE_COUNT = 10

/**
 * "Two-step verification" in Sign-in and security: the authenticator app (set up with a QR code and its first code,
 * removed after a confirmation), the recovery codes (shown once, replaced on demand) and the status from
 * GET /api/auth/second-factor. Every change updates the shown status in place; only the first load shows the loader.
 * `refreshKey` changes when the passkeys change elsewhere: the status is read again in the background.
 */
export function SecondFactorCard({ account, refreshKey = 0 }: { account: Account; refreshKey?: number }) {
  const t = useT()
  const [status, setStatus] = useState<SecondFactorStatus | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  // Bumped by every local change: a background read that started before it is stale and is dropped.
  const versionRef = useRef(0)
  const loadedRef = useRef(false)
  const change = (next: (s: SecondFactorStatus) => SecondFactorStatus) => {
    versionRef.current++
    setStatus((s) => (s ? next(s) : s))
  }

  const load = useCallback(async () => {
    const version = versionRef.current
    try {
      const next = await getSecondFactorStatus()
      if (version === versionRef.current) setStatus(next)
      loadedRef.current = true
      setLoadError(null)
    } catch (err) {
      // a failed background read keeps what is shown; only the first load shows the error state
      if (!loadedRef.current) setLoadError(err)
    }
  }, [])
  useEffect(() => { void load() }, [load, refreshKey])

  // Just signed in with a recovery code: the lost factor is replaced on the two-step page, so open it.
  const recovering = status?.StepUpMethod === "recovery-code" && factorStepUpFresh(status)
  const { recover, open } = useSecurity()
  useEffect(() => {
    if (recovering) recover()
  }, [recovering, recover])

  const fresh = factorStepUpFresh(status)
  const methods = status ? confirmMethods(status, passkeysSupported()) : []
  const markStepUp = (method: ConfirmMethod) => change((s) => ({ ...s, StepUpMethod: method, StepUpExpiresAt: new Date(Date.now() + STEP_UP_WINDOW_MS).toISOString() }))
  const clearStepUp = () => change((s) => ({ ...s, StepUpMethod: null, StepUpExpiresAt: null }))

  // A failed confirmation or action: a stale sign-in goes to sign-in and back, a missing step-up brings the fields
  // back, an error of the code or password stays beside its field, the rest on the dialog.
  const fail = (err: unknown, confirmed: ConfirmMethod | null, form: ConfirmForm, setFormError: (make: () => string) => void) => {
    if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
      redirectToSignInAgain(err.signInUrl, window.location.href)
      return
    }
    if (err instanceof ApiError && err.code === STEP_UP_REQUIRED) {
      clearStepUp()
      setFormError(() => localizedError(err))
      return
    }
    const place = confirmed ? confirmErrorPlace(err, confirmed) : { form: () => localizedError(err) }
    if (place.field) form.setFieldError(place.field)
    else setFormError(place.form ?? (() => localizedError(err)))
  }

  // -- set up: confirm, then the QR code and the first code ---------------------------------------------------------
  const [startOpen, setStartOpen] = useState(false)
  const [startBusy, setStartBusy] = useState(false)
  const [startError, setStartError] = useTextState()
  const startMethods: ConfirmMethod[] = status?.HasSecondFactor ? (fresh ? [] : methods) : ["password"]
  const startForm = useConfirmForm(startMethods, account.HasPassword)
  const startReady = status?.HasSecondFactor ? fresh || (startMethods.length > 0 && startForm.ready) : startForm.ready

  const openStart = () => { startForm.reset(); setStartError(null); setStartOpen(true) }
  // Closing or finishing a dialog forgets what was typed (the password, a code).
  const closeStart = () => { setStartOpen(false); startForm.reset(); setStartError(null) }
  const start = async () => {
    setStartBusy(true)
    setStartError(null)
    startForm.setFieldError(null)
    let confirmed: ConfirmMethod | null = null
    try {
      let enrolment: TotpEnrolment
      if (!status?.HasSecondFactor) {
        // the first factor: the current password confirms it (an account without one, a recent sign-in)
        confirmed = "password"
        enrolment = await beginTotp(account.HasPassword ? startForm.password : undefined)
      } else {
        if (!fresh && startForm.method) {
          confirmed = startForm.method
          await startForm.confirm()
          markStepUp(startForm.method)
        }
        confirmed = null
        enrolment = await beginTotp()
      }
      closeStart()
      setScanCode("")
      setScanCodeError(null)
      setScanError(null)
      setEnrolment(enrolment)
    } catch (err) {
      fail(err, confirmed, startForm, setStartError)
    } finally {
      setStartBusy(false)
    }
  }

  const [enrolment, setEnrolment] = useState<TotpEnrolment | null>(null)
  const [scanCode, setScanCode] = useState("")
  const [scanCodeError, setScanCodeError] = useTextState()
  const [scanError, setScanError] = useTextState()
  const [scanBusy, setScanBusy] = useState(false)
  const codeRef = useRef<HTMLInputElement>(null)
  const [shownCodes, setShownCodes] = useState<string[] | null>(null)
  // The secret and the typed code go with the dialog.
  const closeScan = () => { setEnrolment(null); setScanCode(""); setScanCodeError(null); setScanError(null) }

  // The confirmation made at the start holds five minutes, and an app takes longer to install: past that the account's
  // passkey (its only factor while the authenticator is being set up) is asked for again and the setup goes on.
  const canConfirmAgain = Boolean(status?.HasSecondFactor) && methods.includes("passkey")
  const confirmAgain = async () => {
    await stepUp("passkey")
    markStepUp("passkey")
  }
  const sendCode = async () => {
    if (canConfirmAgain && !factorStepUpFresh(status)) await confirmAgain()
    try {
      return await finishTotpFactor(scanCode)
    } catch (err) {
      // the server's clock decides, whatever this page thought
      if (!canConfirmAgain || !(err instanceof ApiError) || err.code !== STEP_UP_REQUIRED) throw err
      await confirmAgain()
      return finishTotpFactor(scanCode)
    }
  }

  const finish = async () => {
    if (scanCode.length !== TOTP_DIGITS) { setScanCodeError(() => t("validation.totpCode")); return }
    setScanBusy(true)
    setScanError(null)
    setScanCodeError(null)
    try {
      const { RecoveryCodes: codes, Pending } = await sendCode()
      // A super administrator's first factor is held until the mailed link is opened: that step has its own screen.
      if (Pending) {
        closeScan()
        window.location.assign(enrolmentUrl(window.location.href))
        return
      }
      // A factor change forgets every step-up of the account (backend afterFactorChange).
      change((s) => ({
        ...s,
        TOTPEnabled: true,
        TOTPConfirmedAt: new Date().toISOString(),
        HasSecondFactor: true,
        RecoveryCodesLeft: codes.length > 0 ? codes.length : s.RecoveryCodesLeft,
        StepUpMethod: null,
        StepUpExpiresAt: null,
      }))
      closeScan()
      toast.success(() => t("totp.added"))
      if (codes.length > 0) setShownCodes(codes)
    } catch (err) {
      const fieldError = fieldErrorMessage(err, [TOTP_INVALID_CODE, TOTP_CODE_USED])
      if (fieldError) setScanCodeError(fieldError)
      else if (isPasskeyDismissed(err)) setScanError(() => t("stepUp.passkeyCancelled"))
      else if (err instanceof ApiError && err.code === STEP_UP_REQUIRED) { clearStepUp(); setScanError(() => localizedError(err)) }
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

  // -- remove -------------------------------------------------------------------------------------------------------
  const [removeOpen, setRemoveOpen] = useState(false)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useTextState()
  const removeForm = useConfirmForm(methods, account.HasPassword)
  const openRemove = () => { removeForm.reset(); setRemoveError(null); setRemoveOpen(true) }
  const closeRemove = () => { setRemoveOpen(false); removeForm.reset(); setRemoveError(null) }
  const remove = async () => {
    setRemoveBusy(true)
    setRemoveError(null)
    removeForm.setFieldError(null)
    let confirmed: ConfirmMethod | null = null
    try {
      if (!fresh && removeForm.method) {
        confirmed = removeForm.method
        await removeForm.confirm()
        markStepUp(removeForm.method)
      }
      confirmed = null
      await removeTotp()
      change((s) => ({
        ...s,
        TOTPEnabled: false,
        TOTPConfirmedAt: null,
        HasSecondFactor: s.Passkeys > 0,
        // the recovery codes go with the last factor
        RecoveryCodesLeft: s.Passkeys > 0 ? s.RecoveryCodesLeft : 0,
        StepUpMethod: null,
        StepUpExpiresAt: null,
      }))
      closeRemove()
      toast.success(() => t("totp.removed"))
    } catch (err) {
      fail(err, confirmed, removeForm, setRemoveError)
    } finally {
      setRemoveBusy(false)
    }
  }

  // -- new recovery codes -------------------------------------------------------------------------------------------
  const [regenOpen, setRegenOpen] = useState(false)
  const [regenBusy, setRegenBusy] = useState(false)
  const [regenError, setRegenError] = useTextState()
  const regenForm = useConfirmForm(methods, account.HasPassword)
  const openRegen = () => { regenForm.reset(); setRegenError(null); setRegenOpen(true) }
  const closeRegen = () => { setRegenOpen(false); regenForm.reset(); setRegenError(null) }
  const regenerate = async () => {
    setRegenBusy(true)
    setRegenError(null)
    regenForm.setFieldError(null)
    let confirmed: ConfirmMethod | null = null
    try {
      if (!fresh && regenForm.method) {
        confirmed = regenForm.method
        await regenForm.confirm()
        markStepUp(regenForm.method)
      }
      confirmed = null
      const codes = await regenerateRecoveryCodes()
      change((s) => ({ ...s, RecoveryCodesLeft: codes.length }))
      closeRegen()
      setShownCodes(codes)
    } catch (err) {
      fail(err, confirmed, regenForm, setRegenError)
    } finally {
      setRegenBusy(false)
    }
  }

  const needsFields = !fresh
  const lastFactor = status ? status.Passkeys === 0 : false

  const unknown = status ? undefined : loadError ? t("profile.rows.loadError") : undefined
  const codesLeft = status?.HasSecondFactor ? t("recoveryCodes.left", { n: status.RecoveryCodesLeft, total: RECOVERY_CODE_COUNT }) : undefined
  useRowInfo("two-step", {
    state: status ? (status.HasSecondFactor ? t("profile.rows.on") : t("profile.rows.off")) : unknown,
    tone: status?.HasSecondFactor ? "ok" : undefined,
  })
  useRowInfo("recovery", {
    state: codesLeft,
    tone: status?.HasSecondFactor && status.RecoveryCodesLeft === 0 ? "danger" : undefined,
    absent: !status?.HasSecondFactor,
  })
  // the two pages share the loading and the load error of the one status
  const pending = status !== null ? null : loadError
    ? <LoadError message={t("secondFactor.loadError")} error={loadError} onRetry={() => { setLoadError(null); void load() }} />
    : <LoadingArea label={t("common.loading")} />

  return (
    <>
    <SecurityPage section="two-step" title={t("secondFactor.title")} hint={t("secondFactor.description")}>
        {pending}
        {status && (
          <>
            {status.StepUpMethod === "recovery-code" && fresh && (
              <Alert>
                <AlertDescription>{t("secondFactor.recoveryNotice")}</AlertDescription>
              </Alert>
            )}
            <div className="flex min-h-10 items-center justify-between gap-3 border-y border-line py-2">
              <p className="min-w-0 text-sm">
                <span className="font-medium text-ink">{t("totp.title")}</span>
                <span className="text-dim"> · {status.TOTPEnabled ? t("totp.enabled") : t("totp.notSet")}</span>
              </p>
              {status.TOTPEnabled ? (
                <Button variant="danger-ghost" size="icon-sm" aria-label={t("totp.removeLabel")} onClick={openRemove}>
                  <Trash2 aria-hidden="true" />
                </Button>
              ) : (
                <Button variant="outline" onClick={openStart}>{t("totp.setUp")}</Button>
              )}
            </div>
            <p className="text-sm text-dim">
              {status.Passkeys > 0 && !status.TOTPEnabled ? t("secondFactor.byPasskey") : t("secondFactor.passkeyCounts")}{" "}
              <a
                href="?tab=security&section=passkeys"
                className={inlineLinkClass}
                onClick={(event) => { event.preventDefault(); open("passkeys") }}
              >
                {t("profile.passkeys.title")}
              </a>
            </p>
          </>
        )}
    </SecurityPage>
    <SecurityPage section="recovery" title={t("recoveryCodes.title")} hint={t("recoveryCodes.hint")}>
        {pending}
        {status && !status.HasSecondFactor && <p className="text-sm text-ink">{t("recoveryCodes.needFactor")}</p>}
        {status?.HasSecondFactor && (
          <div className="flex min-h-10 flex-wrap items-center justify-between gap-3">
            <p className={status.RecoveryCodesLeft === 0 ? "text-sm text-danger" : "text-sm text-ink"}>{codesLeft}</p>
            <Button variant="outline" onClick={openRegen}>{t("recoveryCodes.regenerate")}</Button>
          </div>
        )}
    </SecurityPage>

        <ConfirmDialog
          open={startOpen}
          onCancel={closeStart}
          busy={startBusy}
          busyLabel={t("common.busy.preparingSetup")}
          error={startError}
          title={t("totp.startTitle")}
          description={t("totp.startBody")}
          confirmLabel={t("totp.startConfirm")}
          disabled={!startReady}
          onConfirm={() => void start()}
        >
          {(!status?.HasSecondFactor || needsFields) && (
            <ConfirmFields idPrefix="totp-start" methods={startMethods} form={startForm} hasPassword={account.HasPassword} disabled={startBusy} />
          )}
        </ConfirmDialog>

        <Dialog open={enrolment !== null} onOpenChange={(next) => { if (!next && !scanBusy) closeScan() }}>
          <DialogContent
            className="max-w-2xl"
            aria-describedby={undefined}
            onOpenAutoFocus={(event) => {
              event.preventDefault()
              // a phone would only raise its keyboard over the key
              if (window.matchMedia?.("(min-width: 640px)").matches === false) (event.target as HTMLElement).focus()
              else codeRef.current?.focus()
            }}
          >
            <DialogHeader>
              <DialogTitle>{t("totp.title")}</DialogTitle>
            </DialogHeader>
            {enrolment && (
              <form className="grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:gap-x-6" noValidate onSubmit={(event) => { event.preventDefault(); if (!scanBusy) void finish() }}>
                <div className="space-y-2 sm:col-start-2 sm:row-start-1">
                  <p className="text-sm font-medium text-ink">{t("totp.stepScan")}</p>
                  <div id="totp-key" className="space-y-1.5">
                    <p className="text-sm text-dim">{t("totp.manualShort")}</p>
                    <div className="flex items-center gap-2">
                      <KeyGroups secret={enrolment.Secret} />
                      <Button type="button" variant="outline" size="icon-sm" aria-label={t("totp.copySecret")} onClick={() => void copySecret()}>
                        <Copy aria-hidden="true" />
                      </Button>
                    </div>
                  </div>
                </div>
                <div className="flex justify-center sm:col-start-1 sm:row-span-2 sm:row-start-1 sm:self-start">
                  <QrCode
                    value={enrolment.URI}
                    label={t("totp.qrLabel")}
                    className="h-36 w-36 rounded-md border sm:h-48 sm:w-48"
                    fallback={<p className="max-w-48 text-sm text-dim">{t("totp.qrUnavailable")}</p>}
                  />
                </div>
                <div className="space-y-2 sm:col-start-2 sm:row-start-2">
                  <Label htmlFor="totp-code">{t("totp.stepCode")}</Label>
                  <Input
                    ref={codeRef}
                    id="totp-code"
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    maxLength={TOTP_DIGITS}
                    className="max-w-40 font-mono tracking-[0.2em]"
                    value={scanCode}
                    disabled={scanBusy}
                    aria-invalid={Boolean(scanCodeError)}
                    aria-describedby={scanCodeError ? "totp-code-error" : undefined}
                    // "123 456" is pasted whole: cleaned before the length limit would cut its last digit
                    onPaste={(e) => { e.preventDefault(); setScanCode(cleanTotpCode(e.clipboardData.getData("text"))); setScanCodeError(null) }}
                    onChange={(e) => { setScanCode(cleanTotpCode(e.target.value)); setScanCodeError(null) }}
                  />
                  {scanCodeError && <p id="totp-code-error" role="alert" className="text-xs font-medium text-destructive">{scanCodeError}</p>}
                  {scanError && <p role="alert" className="text-sm text-destructive">{scanError}</p>}
                </div>
                <DialogFooter className="sm:col-span-2">
                  <Button type="button" variant="outline" disabled={scanBusy} onClick={closeScan}>{t("common.cancel")}</Button>
                  <Button type="submit" busy={scanBusy} busyLabel={t("common.busy.checking")} disabled={scanCode.length !== TOTP_DIGITS}>{t("totp.confirm")}</Button>
                </DialogFooter>
              </form>
            )}
          </DialogContent>
        </Dialog>

        <ConfirmDialog
          open={removeOpen}
          onCancel={closeRemove}
          tone="danger"
          busy={removeBusy}
          busyLabel={t("common.busy.removing")}
          error={removeError}
          title={t("totp.removeTitle")}
          description={lastFactor ? `${t("totp.removeBody")} ${t("totp.removeBodyLast")}` : t("totp.removeBody")}
          confirmLabel={t("totp.removeConfirm")}
          disabled={needsFields && !removeForm.ready}
          onConfirm={() => void remove()}
        >
          {needsFields && <ConfirmFields idPrefix="totp-remove" methods={methods} form={removeForm} hasPassword={account.HasPassword} disabled={removeBusy} />}
        </ConfirmDialog>

        <ConfirmDialog
          open={regenOpen}
          onCancel={closeRegen}
          tone="danger"
          busy={regenBusy}
          busyLabel={t("common.busy.replacing")}
          error={regenError}
          title={t("recoveryCodes.regenerateTitle")}
          description={t("recoveryCodes.regenerateBody")}
          confirmLabel={t("recoveryCodes.regenerateConfirm")}
          disabled={needsFields && !regenForm.ready}
          onConfirm={() => void regenerate()}
        >
          {needsFields && <ConfirmFields idPrefix="codes-regenerate" methods={methods} form={regenForm} hasPassword={account.HasPassword} disabled={regenBusy} />}
        </ConfirmDialog>

        <RecoveryCodesDialog codes={shownCodes} email={account.Email} onDone={() => setShownCodes(null)} />
    </>
  )
}
