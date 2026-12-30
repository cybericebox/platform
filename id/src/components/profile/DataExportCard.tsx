"use client"

import React, { useEffect, useRef, useState } from "react"
import { Download } from "lucide-react"

import { ApiError, STEP_UP_REQUIRED } from "@/api/client"
import { downloadMyData, type ExportFile } from "@/api/exportData"
import { Button } from "@/components/ui/button"
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card"
import { FormError } from "@/components/ui/form-error"
import { localizedError, waitText } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { inlineLinkClass } from "@/components/auth/parts"
import { rememberExport, takeExport } from "@/lib/exportAfterSignIn"
import { confirmIdentity } from "@/lib/identityConfirm"
import type { Account } from "./types"
import { useT, useTextState } from "@/i18n/useT"

// The limit of this very download (70428): the general "too many attempts" reads as if the person did something wrong.
const EXPORT_LIMIT = 70428
const exportError = (err: unknown): string => err instanceof ApiError && err.code === EXPORT_LIMIT && err.retryAfter
  ? t("profile.privacy.exportLimit", { wait: waitText(err.retryAfter) })
  : localizedError(err)

export function DataExportCard({ account }: { account: Account }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useTextState()
  // The received file stays at hand: a browser may drop a download that no click started (after a passkey prompt or a
  // new sign-in), and the page cannot tell.
  const [file, setFile] = useState<ExportFile | null>(null)
  useEffect(() => () => { if (file) URL.revokeObjectURL(file.url) }, [file])

  // The file comes by its own request (not the api client), so the confirmation is asked for here.
  const fetchFile = async () => {
    try {
      return await downloadMyData()
    } catch (err) {
      if (!(err instanceof ApiError && err.code === STEP_UP_REQUIRED)) throw err
      // The confirmation may lead to a new sign-in, which leaves the page: the wish is kept for the way back.
      rememberExport(account.ID)
      const confirmed = await confirmIdentity("account.export")
      takeExport(account.ID)
      if (!confirmed) throw err
      return downloadMyData()
    }
  }

  const download = async () => {
    setBusy(true)
    setError(null)
    try {
      setFile(await fetchFile())
    } catch (err) {
      setError(() => exportError(err))
    } finally {
      setBusy(false)
    }
  }

  // Back from the new sign-in: the download the person asked for starts by itself.
  const downloadRef = useRef(download)
  useEffect(() => {
    if (takeExport(account.ID)) void downloadRef.current()
  }, [account.ID])

  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.privacy.exportTitle")}</CardTitle>
        <CardDescription>{t("profile.privacy.exportDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <FormError message={error} />
        <Button type="button" variant="outline" busy={busy} busyLabel={t("profile.privacy.exporting")} onClick={() => void download()}>
          <Download aria-hidden="true" />
          {t("profile.privacy.exportButton")}
        </Button>
        <p role="status" className="text-sm text-dim empty:hidden">
          {file && <>{t("profile.privacy.exportReady")} <a href={file.url} download={file.name} className={inlineLinkClass}>{t("profile.privacy.exportSaveAgain")}</a></>}
        </p>
      </CardContent>
    </Card>
  )
}
