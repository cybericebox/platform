"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useRef, useState } from "react"
import { ApiError } from "@/api/client"
import { confirmMethods, getStepUpStatus, loadStepUp, passkeyPage, recoveryPage, stepUp, stepUpFresh, type ConfirmMethod } from "@/api/stepUp"
import { ConfirmPicture } from "@/components/state-pictures/StatePicture"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { LoadError } from "@/components/ui/load-error"
import { PasswordInput } from "@/components/ui/password-input"
import { LoadingArea } from "@/components/ui/spinner"
import { localizedError } from "@/i18n/apiError"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { idOrigin } from "@/lib/origins"

// A sign-in too old for an account without a password: only a new one confirms.
const REAUTH_REQUIRED = 60429
// Refusals that belong to the typed code or password.
const FIELD_ERRORS = [20410, 23802, 23808, 23811]

type Loaded = Awaited<ReturnType<typeof loadStepUp>>

/** How long the confirmed picture stays before the dialog closes; the held request goes on at once. */
export const CONFIRMED_MS = 700

/**
 * "Confirm it is you", over whatever the person was doing: a request answered with STEP_UP_REQUIRED opens it
 * (lib/identityConfirm) and goes on by itself after the confirmation. Mounted once, in the root layout.
 */
export function IdentityConfirmDialog() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [data, setData] = useState<Loaded | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const [chosen, setChosen] = useState<ConfirmMethod | null>(null)
  const [value, setValue] = useState("")
  const [error, setError] = useState<{ text: string; field: boolean } | null>(null)
  const [busy, setBusy] = useState(false)
  const settle = useRef<((confirmed: boolean) => void) | null>(null)
  const [confirmed, setConfirmed] = useState(false)
  const closingRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  // closing forgets what was typed
  const close = useCallback((confirmed: boolean) => {
    setOpen(false)
    setValue("")
    setError(null)
    settle.current?.(confirmed)
    settle.current = null
  }, [])

  // The request that was waiting goes on; the dialog stays for a moment to show that it is done.
  const done = useCallback(() => {
    settle.current?.(true)
    settle.current = null
    setBusy(true)
    setConfirmed(true)
    closingRef.current = setTimeout(() => { setBusy(false); close(true) }, CONFIRMED_MS)
  }, [close])

  const load = useCallback(async () => {
    setLoadError(null)
    try { setData(await loadStepUp()) } catch (cause) { setLoadError(cause) }
  }, [])

  useEffect(() => {
    const unregister = registerIdentityConfirm(() => new Promise<boolean>((resolve) => {
      settle.current = resolve
      // every time from nothing: the factors may have changed since, and a typed code is good once
      setData(null)
      setChosen(null)
      setValue("")
      setError(null)
      clearTimeout(closingRef.current)
      setConfirmed(false)
      setBusy(false)
      setOpen(true)
      void load()
    }))
    return () => { unregister(); clearTimeout(closingRef.current); settle.current?.(false); settle.current = null }
  }, [load])

  // Confirmed in another tab (the passkey): back here, go on by itself.
  useEffect(() => {
    if (!open) return
    const check = () => { getStepUpStatus().then((status) => { if (settle.current && stepUpFresh(status)) done() }, () => undefined) }
    window.addEventListener("focus", check)
    return () => window.removeEventListener("focus", check)
  }, [open, done])

  const methods = data ? confirmMethods(data.status) : []
  const method = chosen && methods.includes(chosen) ? chosen : methods[0] ?? null
  const needsPassword = method === "password" && data?.hasPassword
  const ready = method === "passkey" || (method === "totp" ? value.length === 6 : method === "password" && (!needsPassword || value !== ""))

  async function submit() {
    if (!method || !ready || busy) return
    if (method === "passkey") {
      window.open(passkeyPage(idOrigin, window.location.href), "_blank", "noopener")
      return
    }
    setBusy(true)
    setError(null)
    try {
      await stepUp(method, value)
      done()
    } catch (cause) {
      if (cause instanceof ApiError && cause.code === REAUTH_REQUIRED) {
        window.location.assign(recoveryPage(idOrigin, window.location.href))
        return
      }
      setError({ text: localizedError(cause), field: cause instanceof ApiError && FIELD_ERRORS.includes(cause.code ?? 0) })
      setBusy(false)
    }
  }

  const fieldError = error?.field ? error.text : null
  const label = method === "totp" ? t("stepUp.code") : t("stepUp.password")
  const fieldProps = {
    id: "identity-value", value, disabled: busy, autoFocus: true,
    "aria-invalid": Boolean(fieldError), "aria-describedby": fieldError ? "identity-value-error" : undefined,
  }

  return (
    <ConfirmDialog open={open} onCancel={() => close(false)} title={t("stepUp.title")}
      confirmLabel={t(method === "passkey" ? "stepUp.submitPasskey" : "stepUp.submit")} busyLabel={t("stepUp.confirming")} busy={busy}
      disabled={!data || !ready} error={error && !error.field ? error.text : null} onConfirm={() => { void submit() }}>
      <div className="flex min-h-48 flex-col justify-center gap-3">
        {data && method && <ConfirmPicture kind={method} ok={confirmed} />}
        {loadError ? <LoadError compact message={t("stepUp.loadError")} error={loadError} onRetry={() => { void load() }} />
          : !data ? <LoadingArea compact />
          : <>
            {methods.length > 1 && <fieldset className="space-y-2">
              <legend className="sr-only">{t("stepUp.methods")}</legend>
              {methods.map((m) => <label key={m} className="flex min-h-9 cursor-pointer items-start gap-2">
                <input type="radio" name="identity-method" checked={method === m} disabled={busy} onChange={() => { setChosen(m); setValue(""); setError(null) }} className="mt-0.5 h-4 w-4 shrink-0 cursor-pointer accent-primary" />
                <span className="text-sm leading-snug">{t(`stepUp.method.${m}`)}</span>
              </label>)}
            </fieldset>}
            {(method === "totp" || needsPassword) && <div className="space-y-2">
              <label htmlFor="identity-value" className="text-sm font-medium">{label}</label>
              {method === "totp"
                ? <Input {...fieldProps} inputMode="numeric" autoComplete="one-time-code" className="font-mono tracking-[0.2em]" onChange={(event) => { setValue(event.target.value.replace(/\D/g, "").slice(0, 6)); setError(null) }} />
                : <PasswordInput {...fieldProps} autoComplete="current-password" onChange={(event) => { setValue(event.target.value); setError(null) }} />}
              {fieldError && <p id="identity-value-error" role="alert" className="text-xs font-medium text-destructive">{fieldError}</p>}
            </div>}
            {method === "passkey" && <p className="text-sm text-muted-foreground">{t("stepUp.passkeyHint")}</p>}
            {method === "password" && !data.hasPassword && <p className="text-sm text-muted-foreground">{t("stepUp.recentSignInHint")}</p>}
            {data.status.HasSecondFactor && <p><a href={recoveryPage(idOrigin, window.location.href)} className="text-xs font-medium text-primary hover:underline">{t("stepUp.useRecoveryCode")}</a></p>}
          </>}
      </div>
    </ConfirmDialog>
  )
}
