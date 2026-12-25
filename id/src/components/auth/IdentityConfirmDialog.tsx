"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"

import { apiGet, ApiError } from "@/api/client"
import { REAUTH_REQUIRED, getSecondFactorStatus, type SecondFactorStatus } from "@/api/secondFactor"
import { authLinkClass } from "@/components/auth/parts"
import { ConfirmPicture } from "@/components/state-pictures/StatePicture"
import { ConfirmFields, confirmErrorPlace, useConfirmForm } from "@/components/profile/StepUpFields"
import type { Account } from "@/components/profile/types"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useT, useTextState } from "@/i18n/useT"
import { confirmWindowURL, useConfirmWindow } from "@/lib/confirmWindow"
import { confirmReason } from "@/lib/confirmAction"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { appPath } from "@/lib/language"
import { passkeysSupported } from "@/lib/passkey"
import { confirmMethods, factorStepUpFresh, stepUpFresh } from "@/lib/stepUp"

type Loaded = { status: SecondFactorStatus; hasPassword: boolean }

/** How long the confirmed picture stays before the dialog closes; the held request goes on at once. */
export const CONFIRMED_MS = 700

const stepUpURL = (action?: string) => confirmWindowURL(`${window.location.origin}${appPath("/step-up/")}`, window.location.href, action)
// A new sign-in in the window, then the /step-up page confirms and closes it.
const signInAgainURL = (action?: string) => `${window.location.origin}${appPath("/sign-in/")}?reauth=1&return_to=${encodeURIComponent(`${stepUpURL(action)}&signed=1`)}`

/**
 * "Confirm it is you", over whatever the person was doing: any request the backend answers with STEP_UP_REQUIRED opens it
 * (lib/identityConfirm) and goes on by itself after the confirmation. Mounted once, in the root layout. The page is never
 * left: what needs a new sign-in (an account without a password, a recovery code) happens in the confirmation window.
 */
export function IdentityConfirmDialog() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const settle = useRef<((confirmed: boolean) => void) | null>(null)
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [action, setAction] = useState<string>()
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const closingRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [formError, setFormError] = useTextState()
  // The window waits for a recovery code: that confirms a change of the factors only.
  const recovering = useRef(false)

  const methods = data ? confirmMethods(data.status, passkeysSupported()) : []
  const form = useConfirmForm(methods, data?.hasPassword ?? false)
  const { reset } = form

  // The request that was waiting goes on; the dialog stays for a moment to show that it is done.
  const done = () => {
    settle.current?.(true)
    settle.current = null
    setBusy(true)
    setConfirmed(true)
    closingRef.current = setTimeout(() => { setBusy(false); close(true) }, CONFIRMED_MS)
  }

  const { state: windowState, link: windowLink, start: startWindow, openTab, stop: stopWindow } = useConfirmWindow({
    url: () => (recovering.current ? signInAgainURL(action) : stepUpURL(action)),
    getStatus: getSecondFactorStatus,
    isFresh: (status) => (recovering.current ? factorStepUpFresh(status) : stepUpFresh(status)),
    onConfirmed: done,
  })
  const inWindow = windowState !== null

  const openInWindow = (recovery: boolean) => {
    recovering.current = recovery
    setFormError(null)
    setBusy(false)
    startWindow()
  }

  // closing forgets what was typed (the password, a code)
  const close = (confirmed: boolean) => {
    stopWindow()
    setOpen(false)
    reset()
    setFormError(null)
    settle.current?.(confirmed)
    settle.current = null
  }

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [status, account] = await Promise.all([getSecondFactorStatus(), apiGet<Account>("/api/auth/account")])
      setData({ status, hasPassword: account.HasPassword })
    } catch (err) {
      setLoadError(err)
    }
  }, [])

  const start = useRef<() => void>(() => {})
  useEffect(() => {
    start.current = () => {
      // every time from nothing: the factors may have changed since, and a typed code is good once
      stopWindow()
      setData(null)
      setFormError(null)
      reset()
      clearTimeout(closingRef.current)
      setConfirmed(false)
      setBusy(false)
      setOpen(true)
      void load()
    }
  })
  useEffect(() => {
    const unregister = registerIdentityConfirm((code) => new Promise<boolean>((resolve) => {
      setAction(code)
      settle.current = resolve
      start.current()
    }))
    return () => { unregister(); stopWindow(); clearTimeout(closingRef.current); settle.current?.(false); settle.current = null }
  }, [stopWindow])

  // The field to type in takes the focus once it is there. Only then: a later change of method leaves the focus on the
  // radio, so the arrow keys keep working.
  const body = useRef<HTMLDivElement>(null)
  const { method } = form
  const loaded = data !== null
  useEffect(() => {
    if (!open || !loaded) return
    // after the dialog has put its own first focus, however fast the data came
    const timer = setTimeout(() => body.current?.querySelector<HTMLInputElement>("input:not([type=radio])")?.focus())
    return () => clearTimeout(timer)
  }, [open, loaded])

  const submit = async () => {
    if (!form.ready || !method || busy) return
    setBusy(true)
    setFormError(null)
    form.setFieldError(null)
    try {
      await form.confirm()
      done()
    } catch (err) {
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
        openInWindow(false)
        return
      }
      const place = confirmErrorPlace(err, method)
      if (place.field) form.setFieldError(place.field)
      else setFormError(place.form ?? null)
      setBusy(false)
    }
  }

  const windowLabel = t("stepUp.windowFullScreen")
  const methodLabel = method === "passkey" ? t("stepUp.submitPasskey") : t("stepUp.submit")

  return (
    <ConfirmDialog
      open={open}
      onCancel={() => close(false)}
      title={t("stepUp.title")}
      description={confirmReason(t, action)}
      confirmLabel={inWindow ? windowLabel : methodLabel}
      busyLabel={t("common.busy.confirming")}
      busy={busy}
      disabled={!inWindow && (!loaded || !form.ready)}
      error={formError}
      onConfirm={() => { if (inWindow) openTab(); else void submit() }}
    >
      <div ref={body} className="flex min-h-52 flex-col justify-center gap-4">
        {data && method && <ConfirmPicture kind={method} ok={confirmed} />}
        {windowState === "waiting" ? (
          <LoadingArea message={t("stepUp.windowWaiting")} />
        ) : windowState !== null ? (
          <>
            <p role="status" className="text-center text-sm text-dim">{t(windowState === "unseen" ? "stepUp.windowUnseen" : windowState === "closed" ? "stepUp.windowClosed" : "stepUp.windowBlocked")}</p>
            {windowState === "link" && <p className="text-center text-sm"><a href={windowLink} target="_blank" rel="noopener" className={authLinkClass}>{t("stepUp.windowLink")}</a></p>}
          </>
        ) : data ? (
          <ConfirmFields
            idPrefix="identity"
            methods={methods}
            form={form}
            hasPassword={data.hasPassword}
            disabled={busy}
            onRecovery={() => openInWindow(true)}
          />
        ) : loadError ? (
          <LoadError message={t("stepUp.loadError")} error={loadError} onRetry={() => { void load() }} />
        ) : (
          <LoadingArea label={t("common.loading")} />
        )}
      </div>
    </ConfirmDialog>
  )
}
