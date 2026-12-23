"use client"

import React, { useCallback, useEffect, useRef, useState } from "react"

import { ApiError } from "@/api/client"
import { CONFIRM_MAIL_LIMIT, getSecondFactorStatus, resendSecondFactorMail, type PendingFactor } from "@/api/secondFactor"
import { Button } from "@/components/ui/button"
import { LoadingArea } from "@/components/ui/spinner"

import { ResendMail } from "./ResendMail"
import { t } from "@/i18n/t"
import { useT } from "@/i18n/useT"

const POLL_MS = 5000

const pendingLimit = () => t("secondFactorRequired.pendingLimit")

/**
 * The first factor of a super administrator waits for the link mailed to the account. The crest loader stands while the
 * person opens the mail; the status is read again every few seconds and when the tab gets focus back. When the factor
 * is active (the link was opened, there or elsewhere) `onActive` runs; when the held factor is gone, `onGone` does.
 */
export function SecondFactorPending({
  pending,
  onChange,
  onActive,
  onGone,
  onRestart,
}: {
  pending: PendingFactor
  onChange: (next: PendingFactor) => void
  onActive: () => void
  onGone: () => void
  onRestart: (note?: () => string) => void
}) {
  const t = useT()
  const [now, setNow] = useState(() => Date.now())
  const busyRef = useRef(false)

  const poll = useCallback(async () => {
    if (busyRef.current) return
    busyRef.current = true
    try {
      const status = await getSecondFactorStatus({ retry: false })
      if (status.Pending) onChange(status.Pending)
      else if (status.HasSecondFactor) onActive()
      else onGone()
    } catch {
      // a failed read keeps waiting; the next tick tries again
    } finally {
      busyRef.current = false
    }
  }, [onChange, onActive, onGone])

  useEffect(() => {
    const timer = window.setInterval(() => { setNow(Date.now()); void poll() }, POLL_MS)
    const wake = () => { if (document.visibilityState === "visible") void poll() }
    document.addEventListener("visibilitychange", wake)
    window.addEventListener("focus", wake)
    return () => {
      window.clearInterval(timer)
      document.removeEventListener("visibilitychange", wake)
      window.removeEventListener("focus", wake)
    }
  }, [poll])

  const resend = useCallback(async () => {
    let next
    try {
      next = await resendSecondFactorMail()
    } catch (err) {
      // the limit of mails is used up: only a new setup helps
      if (err instanceof ApiError && err.code === CONFIRM_MAIL_LIMIT) { onRestart(pendingLimit); return }
      throw err
    }
    if (next) {
      onChange(next)
      if (next.ResendAvailableAt) return Math.max(1, Math.ceil((Date.parse(next.ResendAvailableAt) - Date.now()) / 1000))
    }
  }, [onChange, onRestart])

  const expired = Date.parse(pending.ExpiresAt) <= now
  const wait = pending.ResendAvailableAt ? Math.max(0, Math.ceil((Date.parse(pending.ResendAvailableAt) - now) / 1000)) : 0

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-dim">{t("secondFactorRequired.pendingBody", { email: pending.Email })}</p>
      <div className="flex min-h-32 items-center justify-center">
        {expired ? (
          <p role="status" className="text-center text-sm text-dim">{t("secondFactorRequired.pendingExpired")}</p>
        ) : (
          <LoadingArea label={t("secondFactorRequired.pendingWaiting")} message={t("secondFactorRequired.pendingWaiting")} />
        )}
      </div>
      {pending.ResendAvailableAt ? (
        <ResendMail resend={resend} initialSeconds={wait} />
      ) : (
        <p role="status" className="text-sm text-dim">{t("secondFactorRequired.pendingLimit")}</p>
      )}
      <Button type="button" variant="outline" className="w-full" onClick={() => onRestart()}>
        {t("secondFactorRequired.restart")}
      </Button>
    </div>
  )
}
