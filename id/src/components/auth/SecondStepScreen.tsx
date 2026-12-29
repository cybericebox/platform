"use client"

import React, { useCallback, useEffect, useState } from "react"
import Link from "next/link"
import { KeyRound } from "lucide-react"

import { ApiError } from "@/api/client"
import {
  RECOVERY_SIGN_IN_FAILED,
  STEP_UP_FAILED,
  TOTP_CODE_USED,
  TOTP_INVALID_CODE,
  afterSignInUrl,
  getSecondStep,
  secondStepWithCode,
  secondStepWithPasskey,
  type SecondStepMethods,
} from "@/api/secondFactor"
import { Button } from "@/components/ui/button"
import { FormError } from "@/components/ui/form-error"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { localizedError } from "@/i18n/apiError"

import { safeReturnTo } from "@/lib/auth"
import { hosts } from "@/lib/hosts"
import { isPasskeyDismissed, passkeysSupported } from "@/lib/passkey"
import { isRecoveryCode } from "@/lib/stepUp"
import { useUrlParams } from "@/lib/useUrlParams"
import { AuthLayout } from "./AuthLayout"
import { AuthHeading, AuthPane, AuthSwitch, inlineLinkClass } from "./parts"
import { useT, useTextState } from "@/i18n/useT"

/** The sign-in waiting for its second step is gone: expired, finished or out of answers. */
const SECOND_STEP_EXPIRED = 50449
/** Answers about the typed code itself: they stay beside its field. */
const CODE_ERRORS = new Set([STEP_UP_FAILED, TOTP_CODE_USED, TOTP_INVALID_CODE, RECOVERY_SIGN_IN_FAILED])

type State = { methods: SecondStepMethods } | { expired: true } | { failed: unknown } | null

/**
 * /sign-in/second-step: the password or Google passed and the account has a second factor. No session exists yet; the
 * authenticator code, a passkey or a one-time recovery code finishes the sign-in. Not a guest-only page: a person
 * confirming again (step-up with a lost factor) is still signed in here.
 */
export function SecondStepScreen() {
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? ""
  const [state, setState] = useState<State>(null)
  const [recovery, setRecovery] = useState(false)
  const [code, setCode] = useState("")
  const [busy, setBusy] = useState<"code" | "passkey" | null>(null)
  const [fieldError, setFieldError] = useTextState()
  const [formError, setFormError] = useTextState()

  const load = useCallback(async () => {
    try {
      setState({ methods: await getSecondStep() })
    } catch (err) {
      setState(err instanceof ApiError && err.code === SECOND_STEP_EXPIRED ? { expired: true } : { failed: err })
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const methods = state && "methods" in state ? state.methods : null
  const passkey = Boolean(methods?.Passkey) && passkeysSupported()
  const totp = Boolean(methods?.TOTP)
  // With neither usable in this browser only the recovery code is left.
  const byRecovery = recovery || (methods !== null && !totp && !passkey)
  const startOver = `/sign-in${returnTo ? `?return_to=${encodeURIComponent(returnTo)}` : ""}`

  const failed = (err: unknown, onField: boolean) => {
    setBusy(null)
    if (err instanceof ApiError && err.code === SECOND_STEP_EXPIRED) setState({ expired: true })
    else if (onField && err instanceof ApiError && err.code != null && CODE_ERRORS.has(err.code)) // "Confirmation failed" speaks of a step-up; here the person only typed a code.
      setFieldError(() => err.code === STEP_UP_FAILED ? t("secondStep.codeRejected") : localizedError(err))
    else setFormError(() => localizedError(err))
  }

  const finish = async (redirect: string, usedRecovery: boolean) => {
    let target = redirect || safeReturnTo(returnTo || undefined)
    // Whoever lost the factor lands where it is replaced, unless they were heading somewhere in particular.
    if (usedRecovery && !returnTo && target === `https://${hosts().id}/profile/`) target = `${target}?tab=security`
    // The button stays busy while the browser navigates.
    window.location.assign(await afterSignInUrl(target))
  }

  const submitCode = async () => {
    if (busy) return
    setFormError(null)
    setFieldError(null)
    const value = byRecovery ? code.trim().toUpperCase() : code.trim()
    if (byRecovery ? !isRecoveryCode(value) : !/^\d{6}$/.test(value)) {
      setFieldError(() => t(byRecovery ? "validation.recoveryCode" : "secondStep.codeFormat"))
      return
    }
    setBusy("code")
    try {
      await finish(await secondStepWithCode(byRecovery ? "recovery" : "totp", value), byRecovery)
    } catch (err) {
      failed(err, true)
    }
  }

  const withPasskey = async () => {
    if (busy) return
    setFormError(null)
    setFieldError(null)
    setBusy("passkey")
    try {
      await finish(await secondStepWithPasskey(), false)
    } catch (err) {
      if (isPasskeyDismissed(err)) setBusy(null)
      else failed(err, false)
    }
  }

  const switchMode = (next: boolean) => {
    setRecovery(next)
    setCode("")
    setFieldError(null)
    setFormError(null)
  }

  return (
    <AuthLayout variant="signin">
      <AuthPane>
        <AuthHeading title={t("secondStep.title")} subtitle={t(byRecovery ? "secondStep.recoverySubtitle" : "secondStep.subtitle")} />
        <div className="min-h-44">
          {state === null ? (
            <LoadingArea label={t("common.loading")} />
          ) : "failed" in state ? (
            <LoadError message={t("secondStep.loadError")} error={state.failed} onRetry={() => { setState(null); void load() }} />
          ) : "expired" in state ? (
            <div className="space-y-4">
              <p role="alert" className="text-sm text-body">{t("secondStep.expired")}</p>
              <Button asChild className="w-full"><Link href={startOver}>{t("secondStep.signInAgain")}</Link></Button>
            </div>
          ) : (
            <div className="space-y-4">
              {(totp || byRecovery) && (
                <form method="post" className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void submitCode() }}>
                  <div className="space-y-1">
                    <Label htmlFor="second-step-code">{t(byRecovery ? "secondStep.recoveryCode" : "totp.code")}</Label>
                    <Input
                      key={byRecovery ? "recovery" : "totp"}
                      id="second-step-code"
                      name="Code"
                      autoFocus
                      inputMode={byRecovery ? "text" : "numeric"}
                      autoComplete={byRecovery ? "off" : "one-time-code"}
                      placeholder={byRecovery ? t("secondStep.recoveryPlaceholder") : undefined}
                      className="font-mono tracking-[0.2em]"
                      value={code}
                      aria-invalid={Boolean(fieldError)}
                      aria-describedby={fieldError ? "second-step-code-error" : undefined}
                      onChange={(event) => { setCode(event.target.value); setFieldError(null) }}
                    />
                    {fieldError && <p id="second-step-code-error" role="alert" className="text-xs font-medium text-destructive">{fieldError}</p>}
                  </div>
                  <Button type="submit" className="w-full" busy={busy === "code"} busyLabel={t("common.busy.signingIn")} disabled={busy !== null || !code.trim()}>
                    {t("signIn.submit")}
                  </Button>
                </form>
              )}
              {passkey && !byRecovery && (
                <Button type="button" variant={totp ? "outline" : "default"} className="w-full" busy={busy === "passkey"} busyLabel={t("common.busy.signingIn")} disabled={busy !== null} onClick={() => void withPasskey()}>
                  <KeyRound aria-hidden="true" />
                  {t("signIn.withPasskey")}
                </Button>
              )}
              <FormError message={formError} />
              {(totp || passkey) && (
                <p className="flex justify-center text-center text-xs">
                  <button type="button" className={inlineLinkClass} onClick={() => switchMode(!byRecovery)}>
                    {t(byRecovery ? "secondStep.useFactor" : "secondStep.useRecovery")}
                  </button>
                </p>
              )}
            </div>
          )}
        </div>
        <AuthSwitch href={startOver} action={t("secondStep.otherAccount")} />
      </AuthPane>
    </AuthLayout>
  )
}
