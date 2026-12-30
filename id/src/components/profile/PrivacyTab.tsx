"use client"

import { appPath } from "@/lib/language"
import React, { useState } from "react"
import {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
} from "@/components/ui/card"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { toast } from "@/components/ui/toast"
import { apiDelete } from "@/api/client"

import { COOKIE_POLICY_HREF } from "@/components/CookieSettingsLink"
import { LegalLinks } from "@/components/PageFooter"
import { inlineLinkClass } from "@/components/auth/parts"
import { openConsentSettings } from "@/lib/consent"
import type { Account } from "./types"
import { extractError } from "./ProfileTab"
import { DataExportCard } from "./DataExportCard"
import { useT, useTextState } from "@/i18n/useT"

const LEAVE_AFTER_MS = 2000

function CookiesAndLegalCard() {
  const t = useT()
  return (
    <Card>
      <CardHeader>
        <CardTitle>{t("profile.privacy.legalTitle")}</CardTitle>
        <CardDescription>{t("profile.privacy.legalDescription")}</CardDescription>
      </CardHeader>
      <CardContent className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
        <a href={COOKIE_POLICY_HREF} className={inlineLinkClass} onClick={(e) => { e.preventDefault(); openConsentSettings() }}>
          {t("consent.settings")}
        </a>
        <LegalLinks className={inlineLinkClass} />
      </CardContent>
    </Card>
  )
}

export function PrivacyTab({ account }: { account: Account }) {
  const t = useT()
  const [deleteOpen, setDeleteOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const [deleteError, setDeleteError] = useTextState()

  const onDelete = async () => {
    setIsDeleting(true)
    setDeleteError(null)
    try {
      await apiDelete("/api/auth/account")
      toast.success(() => t("profile.account.deleted"))
      // The answer is read before the page leaves; the dialog stays busy meanwhile.
      window.setTimeout(() => {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload after account deletion to discard authenticated client state.
        window.location.href = appPath("/sign-in/")
      }, LEAVE_AFTER_MS)
    } catch (err) {
      setDeleteError(() => extractError(err))
      setIsDeleting(false)
    }
  }

  return (
    <div className="space-y-6">
      <DataExportCard account={account} />
      <CookiesAndLegalCard />

      <Card className="border-danger/40">
        <CardHeader>
          <CardTitle className="text-danger">
            {t("profile.account.dangerTitle")}
          </CardTitle>
          <CardDescription>
            {t("profile.account.dangerDescription")}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <Button variant="destructive" onClick={() => { setDeleteError(null); setDeleteOpen(true) }}>
            {t("profile.account.deleteButton")}
          </Button>
        </CardContent>
      </Card>

      <ConfirmDialog
        open={deleteOpen}
        onCancel={() => setDeleteOpen(false)}
        tone="danger"
        busy={isDeleting}
        busyLabel={t("common.busy.deleting")}
        error={deleteError}
        title={t("profile.account.deleteConfirmTitle")}
        description={t("profile.account.deleteConfirmBody")}
        confirmLabel={t("profile.account.deleteConfirmButton")}
        onConfirm={() => void onDelete()}
      />
    </div>
  )
}
