"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"

import { apiGet, ApiError } from "@/api/client"
import { REAUTH_REQUIRED, getSecondFactorStatus, type SecondFactorStatus } from "@/api/secondFactor"
import { ConfirmFields, confirmErrorPlace, useConfirmForm } from "@/components/profile/StepUpFields"
import type { Account } from "@/components/profile/types"
import { Button } from "@/components/ui/button"
import { FormError } from "@/components/ui/form-error"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"

import { redirectToSignInAgain, safeReturnTo } from "@/lib/auth"
import { passkeysSupported } from "@/lib/passkey"
import { confirmReason } from "@/lib/confirmAction"
import { confirmMethods, stepUpFresh } from "@/lib/stepUp"
import { Wordmark } from "@/components/brand/Wordmark"
import { useUrlParams } from "@/lib/useUrlParams"
import { AuthLayout } from "./AuthLayout"
import { AuthHeading, AuthPane, inlineLinkClass } from "./parts"
import { useT, useTextState } from "@/i18n/useT"

type Loaded = { status: SecondFactorStatus; hasPassword: boolean }

/**
 * /step-up?return_to=: confirm the signed-in person on this session (5 minutes), then go back. A passkey with user
 * verification or an authenticator code; the password only for an account without a second factor. return_to goes
 * through the same guard as every auth page (safeReturnTo: our sites only, else the profile).
 *
 * window=1 is the small window a site opens over its page (lib/confirmWindow): no side panel, the main method starts by
 * itself (the passkey first), the others wait behind a link, and after the confirmation the window closes itself; the
 * site learns of it from the server. signed=1 is the way back from a new sign-in made inside that window.
 */
export function StepUpScreen() {
  const t = useT()
  const params = useUrlParams()
  const returnTo = params?.get("return_to") ?? ""
  const inWindow = params?.get("window") === "1"
  const signedAgain = params?.get("signed") === "1"
  const [showAll, setShowAll] = useState(false)
  const [done, setDone] = useState(false)
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)

  const load = useCallback(async () => {
    try {
      // without a session the api client goes to sign-in and comes back here
      const [status, account] = await Promise.all([getSecondFactorStatus(), apiGet<Account>("/api/auth/account")])
      setData({ status, hasPassword: account.HasPassword })
      setLoadError(null)
    } catch (err) {
      setLoadError(err)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  const usable = data ? confirmMethods(data.status, passkeysSupported()) : []
  const all = inWindow ? [...usable].sort((a, b) => Number(b === "passkey") - Number(a === "passkey")) : usable
  const methods = inWindow && !showAll ? all.slice(0, 1) : all
  const form = useConfirmForm(methods, data?.hasPassword ?? false)
  const [busy, setBusy] = useState(false)
  const [formError, setFormError] = useTextState()

  // The window has nowhere to go: it closes, and says so if the browser keeps it.
  const finish = () => {
    if (!inWindow) {
      window.location.assign(safeReturnTo(returnTo || undefined))
      return
    }
    setDone(true)
    window.close()
  }
  // Where a new sign-in comes back to: this same page, told that it happened.
  const backHere = () => {
    const url = new URL(window.location.href)
    url.searchParams.set("signed", "1")
    return url.toString()
  }

  const submit = async () => {
    if (!form.ready || !form.method || busy) return
    const method = form.method
    setBusy(true)
    setFormError(null)
    form.setFieldError(null)
    try {
      await form.confirm()
      // The button stays busy while the browser navigates.
      finish()
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
        redirectToSignInAgain(err.signInUrl, inWindow ? backHere() : window.location.href)
        return
      }
      const place = confirmErrorPlace(err, method)
      if (place.field) form.setFieldError(place.field)
      else setFormError(place.form ?? null)
    }
  }

  // In the window the main method starts by itself, once; a method with nothing to type needs no press at all.
  const started = useRef(false)
  const start = useRef<() => void>(() => {})
  useEffect(() => {
    start.current = () => {
      if (!data) return
      if (signedAgain && stepUpFresh(data.status)) finish()
      else if (form.method === "passkey" || (form.method === "password" && !data.hasPassword)) void submit()
    }
  })
  useEffect(() => {
    if (!inWindow || !data || started.current) return
    started.current = true
    start.current()
  }, [inWindow, data])

  const content = done ? (
    <AuthPane>
      <p role="status" className="text-sm text-body">{t("stepUp.windowDone")}</p>
    </AuthPane>
  ) : (
    <AuthPane>
      <AuthHeading title={t("stepUp.title")} subtitle={confirmReason(t, params?.get("action"))} />
      <div className="min-h-40">
        {data === null && !loadError ? (
          <LoadingArea label={t("common.loading")} />
        ) : data === null ? (
          <LoadError message={t("stepUp.loadError")} error={loadError} onRetry={() => { setLoadError(null); void load() }} />
        ) : (
          <form method="post" className="space-y-4" noValidate onSubmit={(event) => { event.preventDefault(); void submit() }}>
            <ConfirmFields idPrefix="step-up" methods={methods} form={form} hasPassword={data.hasPassword} disabled={busy} returnTo={inWindow ? backHere() : returnTo || undefined} />
            <FormError message={formError} />
            {methods.length > 0 && (
              <Button type="submit" className="w-full" busy={busy} busyLabel={t("common.busy.confirming")} disabled={!form.ready}>
                {form.method === "passkey" ? t("stepUp.submitPasskey") : t("stepUp.submit")}
              </Button>
            )}
          </form>
        )}
      </div>
      {!inWindow ? (
        <p className="mt-1 flex justify-center text-xs text-dim">
          <a href={safeReturnTo(returnTo || undefined)} className={inlineLinkClass}>{t("stepUp.back")}</a>
        </p>
      ) : methods.length < all.length && (
        <p className="mt-1 flex justify-center text-xs">
          <button type="button" className={inlineLinkClass} onClick={() => setShowAll(true)}>{t("stepUp.otherWay")}</button>
        </p>
      )}
    </AuthPane>
  )

  if (inWindow) return (
    <main id="main" tabIndex={-1} className="flex flex-1 flex-col items-center gap-5 px-4 py-6 outline-none">
      <Wordmark size="md" />
      {content}
    </main>
  )
  return <AuthLayout variant="signin">{content}</AuthLayout>
}
