"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"

import { apiGet, ApiError } from "@/api/client"
import { REAUTH_REQUIRED, getSecondFactorStatus, type SecondFactorStatus } from "@/api/secondFactor"
import { ConfirmPicture } from "@/components/state-pictures/StatePicture"
import { ConfirmFields, confirmErrorPlace, useConfirmForm } from "@/components/profile/StepUpFields"
import type { Account } from "@/components/profile/types"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadError } from "@/components/ui/load-error"
import { LoadingArea } from "@/components/ui/spinner"
import { useT, useTextState } from "@/i18n/useT"
import { redirectToSignInAgain } from "@/lib/auth"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { passkeysSupported } from "@/lib/passkey"
import { confirmMethods } from "@/lib/stepUp"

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
  const [formError, setFormError] = useTextState()

  const methods = data ? confirmMethods(data.status, passkeysSupported()) : []
  const form = useConfirmForm(methods, data?.hasPassword ?? false)
  const { reset } = form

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
      // the request that was waiting goes on; the dialog stays for a moment to show that it is done
      settle.current?.(true)
      settle.current = null
      setConfirmed(true)
      closingRef.current = setTimeout(() => { setBusy(false); close(true) }, CONFIRMED_MS)
    } catch (err) {
      if (err instanceof ApiError && err.code === REAUTH_REQUIRED) {
        redirectToSignInAgain(err.signInUrl, window.location.href)
        return
      }
      const place = confirmErrorPlace(err, method)
      if (place.field) form.setFieldError(place.field)
      else setFormError(place.form ?? null)
      setBusy(false)
    }
  }

  return (
    <ConfirmDialog
      open={open}
      onCancel={() => close(false)}
      title={t("stepUp.title")}
      confirmLabel={method === "passkey" ? t("stepUp.submitPasskey") : t("stepUp.submit")}
      busyLabel={t("common.busy.confirming")}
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
          <LoadingArea label={t("common.loading")} />
        )}
      </div>
    </ConfirmDialog>
  )
}
