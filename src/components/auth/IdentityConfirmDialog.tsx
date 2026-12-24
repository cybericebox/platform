"use client"

import { useT } from "@/i18n/useT"
import React, { useCallback, useEffect, useRef, useState } from "react"

import { apiGet, ApiError, redirectRequiredAuth } from "@/api/client"
import { REAUTH_REQUIRED, getSecondFactorStatus, type SecondFactorStatus } from "@/api/secondFactor"
import { ConfirmPicture } from "@/components/state-pictures/StatePicture"
import { ConfirmFields, confirmErrorPlace, useConfirmForm } from "@/components/profile/StepUpFields"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { idOrigin } from "@/lib/origins"
import { confirmMethods, passkeyPage, stepUpFresh } from "@/lib/stepUp"

type Loaded = { status: SecondFactorStatus; hasPassword: boolean }

/** How long the confirmed picture stays before the dialog closes; the held request goes on at once. */
export const CONFIRMED_MS = 700

/**
 * "Confirm it is you", over whatever the person was doing: any request the backend answers with STEP_UP_REQUIRED opens it
 * (lib/identityConfirm) and goes on by itself after the confirmation. Mounted once, in the root layout.
 */
export function IdentityConfirmDialog() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const settle = useRef<((confirmed: boolean) => void) | null>(null)
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [busy, setBusy] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const closingRef = useRef<ReturnType<typeof setTimeout>>(undefined)
  const [formError, setFormError] = useState<string | null>(null)

  // The passkey is used on the page of ID, so this browser's support for it does not matter here.
  const methods = data ? confirmMethods(data.status, true) : []
  const form = useConfirmForm(methods, data?.hasPassword ?? false)
  const { reset } = form

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      const [status, account] = await Promise.all([getSecondFactorStatus(), apiGet<{ HasPassword: boolean }>("/api/auth/account")])
      setData({ status, hasPassword: account.HasPassword })
    } catch (err) {
      setLoadError(err)
    }
  }, [])

  const start = useRef<() => void>(() => {})
  useEffect(() => {
    start.current = () => {
      // every time from nothing: the factors may have changed since, and a typed code is good once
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
    const unregister = registerIdentityConfirm(() => new Promise<boolean>((resolve) => {
      settle.current = resolve
      start.current()
    }))
    return () => { unregister(); clearTimeout(closingRef.current); settle.current?.(false); settle.current = null }
  }, [])

  // closing forgets what was typed (the password, a code)
  const close = (confirmed: boolean) => {
    setOpen(false)
    reset()
    setFormError(null)
    settle.current?.(confirmed)
    settle.current = null
  }

  // The request that was waiting goes on; the dialog stays for a moment to show that it is done.
  const done = () => {
    settle.current?.(true)
    settle.current = null
    setBusy(true)
    setConfirmed(true)
    closingRef.current = setTimeout(() => { setBusy(false); close(true) }, CONFIRMED_MS)
  }

  // Confirmed in another tab (the passkey): back here, go on by itself.
  const doneRef = useRef(done)
  useEffect(() => { doneRef.current = done })
  useEffect(() => {
    if (!open) return
    const check = () => { getSecondFactorStatus().then((status) => { if (settle.current && stepUpFresh(status)) doneRef.current() }, () => undefined) }
    window.addEventListener("focus", check)
    return () => window.removeEventListener("focus", check)
  }, [open])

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
    // The server takes a passkey from the sign-in site only.
    if (method === "passkey") {
      window.open(passkeyPage(idOrigin, window.location.href), "_blank", "noopener")
      return
    }
    setBusy(true)
    setFormError(null)
    form.setFieldError(null)
    try {
      await form.confirm()
      done()
    } catch (err) {
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
        redirectRequiredAuth(err.signInUrl ?? null)
        return
      }
      const place = confirmErrorPlace(err, method)
      if (place.field) form.setFieldError(place.field())
      else setFormError(place.form?.() ?? null)
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onCancel={() => close(false)}
      title={t("stepUp.title")}
      confirmLabel={method === "passkey" ? t("stepUp.submitPasskey") : t("stepUp.submit")}
      busyLabel={t("busy.confirming")}
      busy={busy}
      disabled={!loaded || !form.ready}
      error={formError}
      onConfirm={() => { void submit() }}
    >
      <div ref={body} className="flex min-h-52 flex-col justify-center gap-4">
        {data && method && <ConfirmPicture kind={method} ok={confirmed} />}
        {data ? (
          <ConfirmFields
            idPrefix="identity"
            methods={methods}
            form={form}
            hasPassword={data.hasPassword}
            disabled={busy}
            returnTo={typeof window === "undefined" ? undefined : window.location.href}
          />
        ) : loadError ? (
          <LoadError message={t("stepUp.loadError")} error={loadError} onRetry={() => { void load() }} />
        ) : (
          <LoadingArea label={t("admin.loading")} />
        )}
      </div>
    </ConfirmDialog>
  )
}
