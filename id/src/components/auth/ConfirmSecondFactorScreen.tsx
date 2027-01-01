"use client"
import { DeadLinkPicture, LoadErrorPicture } from "@ui/state-pictures/StatePicture"

import { appPath } from "@/lib/language"
import React, { useCallback, useEffect, useRef, useState } from "react"
import Link from "next/link"
import { CircleCheck } from "lucide-react"

import { ApiError, apiGet } from "@/api/client"
import {
  CONFIRM_LINK_EXPIRED,
  CONFIRM_LINK_INVALID,
  CONFIRM_MAIL_LIMIT,
  NOTHING_TO_CONFIRM,
  TOTP_SECRET_CHANGED,
  confirmSecondFactor,
  getSecondFactorStatus,
} from "@/api/secondFactor"
import { Wordmark } from "@/components/brand/Wordmark"
import { PageFooter } from "@/components/PageFooter"
import { RecoveryCodesDialog } from "@/components/profile/RecoveryCodesDialog"
import { Button } from "@/components/ui/button"
import { PageLoader } from "@/components/ui/spinner"
import { localizedError } from "@/i18n/apiError"

import { redirectToSignIn, safeReturnTo, type Me } from "@/lib/auth"
import { useUrlParams } from "@/lib/useUrlParams"
import { forgetUrlToken, useUrlToken } from "@/lib/useUrlToken"
import { inlineLinkClass } from "./parts"
import { useT } from "@/i18n/useT"

type State =
  | { kind: "ready" }
  | { kind: "busy" }
  | { kind: "codes"; codes: string[] }
  | { kind: "done" }
  | { kind: "error"; message: () => string; restart: boolean }

// Codes after which only a new setup helps; the others (too many tries, network) keep the button to try again.
const RESTART_CODES = [CONFIRM_LINK_INVALID, CONFIRM_LINK_EXPIRED, NOTHING_TO_CONFIRM, CONFIRM_MAIL_LIMIT, TOTP_SECRET_CHANGED]

/**
 * /confirm-second-factor?token=: the link mailed for the first second factor of a super administrator. The token is read
 * once and leaves the address. The owner confirms with a click (a mail scanner that opens the link must not), in the
 * browser that holds the session of the setup: without one the person signs in and comes back to this very link.
 * The recovery codes the confirmation returns are shown once; then the page goes on to the profile.
 */
export function ConfirmSecondFactorScreen() {
  const t = useT()
  const token = useUrlToken(useUrlParams())
  const [state, setState] = useState<State>({ kind: "ready" })
  const [email, setEmail] = useState("")
  const [checked, setChecked] = useState(false)
  const keptTokenRef = useRef<string | null>(null)
  if (token) keptTokenRef.current = token

  const toSignIn = useCallback((signInUrl?: string) => {
    // return to this link, with its token (the address no longer has it)
    const link = `${window.location.origin}${appPath("/confirm-second-factor/")}?token=${encodeURIComponent(keptTokenRef.current ?? "")}`
    redirectToSignIn(signInUrl, link)
  }, [])

  // Without a session the link goes through sign-in first (the setup of this session is the thing it confirms).
  useEffect(() => {
    if (!token) return
    // The token leaves the address and the history entry before any request is sent (it never reaches a log or a Referer).
    window.history.replaceState(window.history.state, "", window.location.pathname)
    let alive = true
    getSecondFactorStatus({ required: false, retry: false })
      .then(() => { if (alive) setChecked(true) })
      .catch((err: unknown) => {
        if (!alive) return
        if (err instanceof ApiError && err.status === 401) toSignIn(err.signInUrl)
        else setChecked(true)
      })
    return () => { alive = false }
  }, [token, toSignIn])

  if (token === null || (token && !checked)) return <PageLoader />
  const view: State = !token && state.kind === "ready" ? { kind: "error", message: () => t("confirmSecondFactor.missing"), restart: true } : state

  const confirm = async () => {
    setState({ kind: "busy" })
    try {
      const result = await confirmSecondFactor(token)
      forgetUrlToken()
      if (result.RecoveryCodes.length === 0) { setState({ kind: "done" }); return }
      try {
        setEmail((await apiGet<Me>("/api/auth/me", undefined, { required: false })).Email)
      } catch {
        // the codes file only lacks the address
      }
      setState({ kind: "codes", codes: result.RecoveryCodes })
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) { toSignIn(err.signInUrl); return }
      setState({ kind: "error", message: () => localizedError(err), restart: err instanceof ApiError && err.code != null && RESTART_CODES.includes(err.code) })
    }
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center p-4 outline-none">
        <div className="flex w-full max-w-md flex-col">
          <div className="mb-6 flex justify-center">
            <Wordmark size="lg" />
          </div>
          <div role="status" className="flex flex-col items-center gap-3 rounded-lg border border-line bg-surface p-8 text-center">
            {(view.kind === "ready" || view.kind === "busy" || view.kind === "codes") && (
              <>
                <h1 className="text-lg font-semibold">{t("confirmSecondFactor.title")}</h1>
                <p className="text-sm text-dim">{t("confirmSecondFactor.body")}</p>
                <Button type="button" className="mt-2" busy={view.kind === "busy"} busyLabel={t("common.busy.confirming")} disabled={view.kind === "codes"} onClick={() => void confirm()}>
                  {t("confirmSecondFactor.confirm")}
                </Button>
              </>
            )}
            {view.kind === "done" && (
              <>
                <CircleCheck size={32} className="text-ok" aria-hidden />
                <h1 className="text-lg font-semibold">{t("confirmSecondFactor.doneTitle")}</h1>
                <p className="text-sm text-dim">{t("confirmSecondFactor.doneBody")}</p>
                <Link href="/profile" className={`text-xs ${inlineLinkClass}`}>{t("confirmSecondFactor.continue")}</Link>
              </>
            )}
            {view.kind === "error" && (
              <>
                {view.restart ? <DeadLinkPicture /> : <LoadErrorPicture />}
                <h1 className="text-lg font-semibold">{t("confirmSecondFactor.failedTitle")}</h1>
                <p className="text-sm text-dim">{view.message()}</p>
                {view.restart ? (
                  <Link href="/second-factor" className={`text-xs ${inlineLinkClass}`}>{t("confirmSecondFactor.restart")}</Link>
                ) : (
                  <Button type="button" variant="outline" onClick={() => setState({ kind: "ready" })}>{t("confirmSecondFactor.retry")}</Button>
                )}
              </>
            )}
          </div>
        </div>
      </main>
      <PageFooter />
      <RecoveryCodesDialog
        codes={view.kind === "codes" ? view.codes : null}
        email={email}
        onDone={() => { setState({ kind: "done" }); window.location.assign(safeReturnTo(undefined)) }}
      />
    </div>
  )
}
