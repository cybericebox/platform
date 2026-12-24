"use client"

import { useT } from "@/i18n/useT"
import { useCallback, useEffect, useRef, useState } from "react"
import { getSecondFactorStatus } from "@/api/secondFactor"
import { ConfirmPicture } from "@/components/state-pictures/StatePicture"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { LoadingArea } from "@/components/ui/spinner"
import { confirmWindowURL, useConfirmWindow } from "@/lib/confirmWindow"
import { registerIdentityConfirm } from "@/lib/identityConfirm"
import { idOrigin } from "@/lib/origins"
import { stepUpFresh, stepUpPage } from "@/lib/stepUp"

/** How long the confirmed picture stays before the dialog closes; the held request goes on at once. */
export const CONFIRMED_MS = 700

/**
 * "Confirm it is you", over whatever the person was doing: a request answered with STEP_UP_REQUIRED opens the window of
 * the sign-in site (lib/confirmWindow) and goes on by itself after the confirmation. Mounted once, in the root layout.
 */
export function IdentityConfirmDialog() {
  const t = useT()
  const [open, setOpen] = useState(false)
  const [confirmed, setConfirmed] = useState(false)
  const settle = useRef<((confirmed: boolean) => void) | null>(null)
  const action = useRef<string | undefined>(undefined)
  const closingRef = useRef<ReturnType<typeof setTimeout>>(undefined)

  const answer = useCallback((yes: boolean) => { settle.current?.(yes); settle.current = null }, [])

  const { state, status, link, start, openTab, stop } = useConfirmWindow({
    url: () => confirmWindowURL(stepUpPage(idOrigin), window.location.href, action.current),
    getStatus: getSecondFactorStatus,
    isFresh: stepUpFresh,
    // The request that was waiting goes on; the dialog stays for a moment to show that it is done.
    onConfirmed: () => {
      answer(true)
      setConfirmed(true)
      closingRef.current = setTimeout(() => setOpen(false), CONFIRMED_MS)
    },
  })

  useEffect(() => {
    const unregister = registerIdentityConfirm((code) => new Promise<boolean>((resolve) => {
      action.current = code
      settle.current = resolve
      clearTimeout(closingRef.current)
      setConfirmed(false)
      setOpen(true)
      start()
    }))
    return () => { unregister(); clearTimeout(closingRef.current); stop(); answer(false) }
  }, [start, stop, answer])

  const cancel = () => { stop(); setOpen(false); answer(false) }

  // The factor the window starts with.
  const kind = !status ? null : status.Passkeys > 0 ? "passkey" : status.TOTPEnabled ? "totp" : "password"

  return (
    <ConfirmDialog open={open} onCancel={cancel} title={t("stepUp.title")}
      confirmLabel={t("stepUp.windowFullScreen")} busyLabel={t("busy.confirming")} busy={confirmed}
      onConfirm={openTab}>
      <div className="flex min-h-48 flex-col items-center justify-center gap-3 text-center">
        {kind && <ConfirmPicture kind={kind} ok={confirmed} />}
        {state === "waiting" && <LoadingArea compact message={t("stepUp.windowWaiting")} />}
        {state !== null && state !== "waiting" && <p role="status" className="text-sm text-muted-foreground">{t(state === "unseen" ? "stepUp.windowUnseen" : state === "closed" ? "stepUp.windowClosed" : "stepUp.windowBlocked")}</p>}
        {state === "link" && <p><a href={link} target="_blank" rel="noopener" className="text-sm font-medium text-primary hover:underline">{t("stepUp.windowLink")}</a></p>}
      </div>
    </ConfirmDialog>
  )
}
