"use client"

import React, { useEffect, useRef, useState } from "react"
import { Download } from "lucide-react"

import { ApiError } from "@/api/client"
import { downloadMyData, type ExportFile } from "@/api/exportData"
import { REAUTH_REQUIRED, getSecondFactorStatus, type ConfirmMethod } from "@/api/secondFactor"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FormError } from "@/components/ui/form-error"
import { localizedError, waitText } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { inlineLinkClass } from "@/components/auth/parts"
import { redirectToSignInAgain } from "@/lib/auth"
import { rememberExport, takeExport } from "@/lib/exportAfterSignIn"
import { passkeysSupported } from "@/lib/passkey"
import { confirmMethods } from "@/lib/stepUp"
import { ConfirmFields, confirmErrorPlace, useConfirmForm } from "./StepUpFields"
import type { Account } from "./types"
import { useT, useTextState } from "@/i18n/useT"

// What the dialog asks for: a confirmation right here, or (where nothing here can confirm) a new sign-in.
type Ask =
  | { kind: "confirm"; methods: ConfirmMethod[]; signInUrl?: string }
  | { kind: "sign-in"; signInUrl?: string; refused?: boolean }

// The limit of this very download (70428): the general "too many attempts" reads as if the person did something wrong.
const EXPORT_LIMIT = 70428
const exportError = (err: unknown): string => err instanceof ApiError && err.code === EXPORT_LIMIT && err.retryAfter
  ? t("profile.privacy.exportLimit", { wait: waitText(err.retryAfter) })
  : localizedError(err)

const needsNewSignIn = (err: unknown): err is ApiError => err instanceof ApiError && err.code === REAUTH_REQUIRED

// This very tab of the profile: where the new sign-in comes back to.
function privacyUrl(): string {
  const url = new URL(window.location.href)
  url.searchParams.set("tab", "privacy")
  return url.toString()
}

export function DataExportCard({ account }: { account: Account }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useTextState()
  // The received file stays at hand: a browser may drop a download that no click started (after a passkey prompt or a
  // new sign-in), and the page cannot tell.
  const [file, setFile] = useState<ExportFile | null>(null)
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])
  const [ask, setAsk] = useState<Ask | null>(null)
  const [working, setWorking] = useState<"confirm" | "file" | "leave" | null>(null)
  const [dialogError, setDialogError] = useTextState()
  const form = useConfirmForm(ask?.kind === "confirm" ? ask.methods : [], account.HasPassword)

  const close = () => { setAsk(null); setWorking(null); setDialogError(null); form.reset() }

  // The file is refused because the sign-in is old: ask for what can confirm this person.
  const askToConfirm = async (signInUrl?: string) => {
    const status = await getSecondFactorStatus()
    setDialogError(null)
    form.reset()
    setAsk(!account.HasPassword && !status.HasSecondFactor
      ? { kind: "sign-in", signInUrl }
      : { kind: "confirm", methods: confirmMethods(status, passkeysSupported()), signInUrl })
  }

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      try {
        setFile(await downloadMyData())
      } catch (err) {
        if (!needsNewSignIn(err)) throw err
        await askToConfirm(err.signInUrl)
      }
    } catch (err) {
      setError(() => exportError(err))
    } finally {
      setBusy(false)
    }
  }

  const confirm = async () => {
    if (ask?.kind !== "confirm" || !form.method) return
    const method = form.method
    setWorking("confirm")
    setDialogError(null)
    form.setFieldError(null)
    try {
      await form.confirm()
    } catch (err) {
      setWorking(null)
      if (needsNewSignIn(err)) { setAsk({ kind: "sign-in", signInUrl: err.signInUrl }); return }
      const place = confirmErrorPlace(err, method)
      if (place.field) form.setFieldError(place.field)
      else setDialogError(place.form ?? (() => localizedError(err)))
      return
    }
    // Confirmed: the file comes at once, no second press.
    setWorking("file")
    try {
      setFile(await downloadMyData())
      close()
    } catch (err) {
      setWorking(null)
      // Refused all the same (a server that does not count the confirmation): say so, do not ask again in a circle.
      if (needsNewSignIn(err)) setAsk({ kind: "sign-in", signInUrl: err.signInUrl, refused: true })
      else setDialogError(() => exportError(err))
    }
  }

  const signInAgain = () => {
    if (ask?.kind !== "sign-in") return
    setWorking("leave")
    rememberExport(account.ID)
    redirectToSignInAgain(ask.signInUrl, privacyUrl())
  }

  // Back from the new sign-in: the download the person asked for starts by itself.
  const downloadRef = useRef(download)
  useEffect(() => {
    if (takeExport(account.ID)) void downloadRef.current()
  }, [account.ID])

  // "Back" from the sign-in page may restore this page as it was left: the button must not stay busy.
  useEffect(() => {
    const restore = (event: PageTransitionEvent) => { if (event.persisted) setWorking(null) }
    window.addEventListener("pageshow", restore)
    return () => window.removeEventListener("pageshow", restore)
  }, [])

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.privacy.exportTitle")}</CardTitle>
        <CardDescription>{t("profile.privacy.exportDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormError message={error} />
        <Button type="button" variant="outline" busy={busy} busyLabel={t("common.busy.preparing")} onClick={() => void download()}>
          <Download aria-hidden="true" />
          {t("profile.privacy.exportButton")}
        </Button>
        <p role="status" className="text-sm text-dim empty:hidden">
          {file && <>{t("profile.privacy.exportReady")} <a href={file.url} download={file.name} className={inlineLinkClass}>{t("profile.privacy.exportSaveAgain")}</a></>}
        </p>
        <ConfirmDialog
          open={ask !== null}
          onCancel={close}
          busy={working !== null}
          busyLabel={working === "file" ? t("common.busy.preparing") : working === "leave" ? t("common.busy.redirecting") : t("common.busy.confirming")}
          title={t("profile.privacy.exportConfirmTitle")}
          description={ask?.kind === "sign-in" ? t(ask.refused ? "profile.privacy.exportRefused" : "profile.privacy.exportSignInBody") : undefined}
          confirmLabel={t(ask?.kind === "sign-in" ? "profile.privacy.exportSignIn" : "profile.privacy.exportConfirm")}
          disabled={ask?.kind === "confirm" && !form.ready}
          error={dialogError}
          onConfirm={() => { if (ask?.kind === "sign-in") signInAgain(); else void confirm() }}
        >
          {ask?.kind === "confirm" && (
            <ConfirmFields idPrefix="export" methods={ask.methods} form={form} hasPassword={account.HasPassword} disabled={working !== null} returnTo={privacyUrl()} />
          )}
        </ConfirmDialog>
      </CardContent>
    </Card>
  )
}
