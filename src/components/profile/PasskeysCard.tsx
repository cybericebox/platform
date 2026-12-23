"use client"

import React, { useCallback, useEffect, useState } from "react"
import { KeyRound, Trash2 } from "lucide-react"

import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"
import { fieldErrorMessage } from "@/components/ui/form-error"
import { toast } from "@/components/ui/toast"
import { apiGet, apiPost, apiDelete, ApiError } from "@/api/client"
import { enrolmentUrl, type FactorResult } from "@/api/secondFactor"
import { redirectToSignInAgain } from "@/lib/auth"
import { localizedError } from "@/i18n/apiError"
import { plural, getLocale } from "@/i18n/t"
import { createPasskey, isPasskeyDismissed, passkeysSupported, type PasskeyCeremony } from "@/lib/passkey"
import type { Account } from "./types"
import { SecurityPage, useRowInfo } from "./SecurityPage"
import { ReauthPasswordField } from "./ReauthPasswordField"
import { RecoveryCodesDialog } from "./RecoveryCodesDialog"
import { useT, useTextState } from "@/i18n/useT"

// Shape of one entry of GET /api/auth/passkeys (daemon passkeyResponse, PascalCase JSON).
interface Passkey {
  ID: string
  Name: string
  CreatedAt: string
  LastUsedAt: string | null
  // A counter rollback marks the key for good: signing in with it is refused, it stays listed until removed.
  Compromised: boolean
  CompromisedAt: string | null
}

const NAME_MAX = 64
const WRONG_PASSWORD = 20410
const REAUTH_REQUIRED = 60429

function formatDate(value: string): string {
  return new Date(value).toLocaleDateString(getLocale(), { day: "numeric", month: "long", year: "numeric" })
}

// onChanged: a passkey was added or removed (it counts as a second factor).
export function PasskeysCard({ account, onChanged }: { account: Account; onChanged?: () => void }) {
  const t = useT()
  const [items, setItems] = useState<Passkey[] | null>(null)
  const [loadError, setLoadError] = useState<unknown>(null)
  const supported = passkeysSupported()

  const load = useCallback(async () => {
    try {
      setItems(await apiGet<Passkey[]>("/api/auth/passkeys"))
      setLoadError(null)
    } catch (err) {
      setLoadError(err)
    }
  }, [])
  useEffect(() => { void load() }, [load])

  // add
  const [addOpen, setAddOpen] = useState(false)
  const [addName, setAddName] = useState("")
  const [addPassword, setAddPassword] = useState("")
  const [addBusy, setAddBusy] = useState(false)
  const [addError, setAddError] = useTextState()
  const [addPasswordError, setAddPasswordError] = useTextState()
  const [addNameError, setAddNameError] = useTextState()
  // The recovery codes of the first second factor, shown this once.
  const [codes, setCodes] = useState<string[] | null>(null)

  const add = async () => {
    const name = addName.trim()
    if (!name) { setAddNameError(() => t("validation.required")); return }
    setAddBusy(true)
    setAddError(null)
    setAddPasswordError(null)
    setAddNameError(null)
    try {
      const ceremony = await apiPost<PasskeyCeremony>(
        "/api/auth/passkeys/registration/begin",
        account.HasPassword ? { CurrentPassword: addPassword } : {},
      )
      const credential = await createPasskey(ceremony.Options)
      const { RecoveryCodes, Pending, ...created } = await apiPost<Passkey & Partial<FactorResult>>("/api/auth/passkeys/registration/finish", {
        CeremonyID: ceremony.CeremonyID,
        Name: name,
        Credential: credential,
      })
      // A super administrator's first factor is held until the mailed link is opened: that step has its own screen.
      if (Pending) {
        window.location.assign(enrolmentUrl(window.location.href))
        return
      }
      setItems((list) => [...(list ?? []), created])
      setAddOpen(false)
      onChanged?.()
      toast.success(() => t("profile.passkeys.added"))
      if (RecoveryCodes?.length) setCodes(RecoveryCodes)
    } catch (err) {
      if (isPasskeyDismissed(err)) setAddError(() => t("profile.passkeys.cancelled"))
      else if (err instanceof ApiError && err.code === REAUTH_REQUIRED) redirectToSignInAgain(err.signInUrl, window.location.href)
      else {
        const passwordError = account.HasPassword ? fieldErrorMessage(err, [WRONG_PASSWORD]) : null
        if (passwordError) setAddPasswordError(passwordError)
        else setAddError(() => localizedError(err))
      }
    } finally {
      setAddBusy(false)
    }
  }

  // remove
  const [removeTarget, setRemoveTarget] = useState<Passkey | null>(null)
  const [removeBusy, setRemoveBusy] = useState(false)
  const [removeError, setRemoveError] = useTextState()
  const [removePassword, setRemovePassword] = useState("")
  const [removePasswordError, setRemovePasswordError] = useTextState()

  const remove = async () => {
    if (!removeTarget) return
    setRemoveBusy(true)
    setRemoveError(null)
    setRemovePasswordError(null)
    try {
      await apiDelete(
        `/api/auth/passkeys/${encodeURIComponent(removeTarget.ID)}`,
        undefined,
        undefined,
        account.HasPassword ? { CurrentPassword: removePassword } : undefined,
      )
      setItems((list) => (list ?? []).filter((p) => p.ID !== removeTarget.ID))
      setRemoveTarget(null)
      onChanged?.()
      toast.success(() => t("profile.passkeys.removed"))
    } catch (err) {
      const passwordError = account.HasPassword ? fieldErrorMessage(err, [WRONG_PASSWORD]) : null
      if (passwordError) setRemovePasswordError(passwordError)
      // An account without a password needs a fresh sign-in: sign in again and come back here.
      else if (err instanceof ApiError && err.code === REAUTH_REQUIRED) redirectToSignInAgain(err.signInUrl, window.location.href)
      else setRemoveError(() => localizedError(err))
    } finally {
      setRemoveBusy(false)
    }
  }

  const compromised = items?.some((p) => p.Compromised)
  useRowInfo("passkeys", {
    state: loadError ? t("profile.rows.loadError") : items === null ? undefined : items.length === 0 ? t("profile.rows.none") : plural("profile.rows.keys", items.length),
    note: compromised ? t("profile.passkeys.compromised") : undefined,
    noteTone: "danger",
  })

  return (
    <SecurityPage section="passkeys" title={t("profile.passkeys.title")} hint={t("profile.passkeys.description")}>
        {items === null && !loadError ? (
          <LoadingArea label={t("common.loading")} />
        ) : loadError ? (
          <LoadError message={t("profile.passkeys.loadError")} error={loadError} onRetry={() => { setLoadError(null); void load() }} />
        ) : items && items.length === 0 ? (
          <p className="text-sm text-ink">{t("profile.passkeys.empty")}</p>
        ) : (
          <ul aria-label={t("profile.passkeys.list")} className="space-y-3">
            {(items ?? []).map((p) => (
              <li key={p.ID} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 rounded-md border p-3">
                <div className="min-w-0">
                  <p className="flex min-w-0 items-center gap-2 text-sm font-semibold">
                    <KeyRound className="h-4 w-4 shrink-0 text-dim" aria-hidden="true" />
                    <span className="break-words [overflow-wrap:anywhere]">{p.Name}</span>
                  </p>
                  {p.Compromised && (
                    <div className="mt-1.5 space-y-1">
                      <span className="inline-block rounded-sm bg-danger-bg px-2 py-0.5 text-xs font-medium text-danger">
                        {t("profile.passkeys.compromised")}
                      </span>
                      <p className="text-xs text-danger">
                        {p.CompromisedAt
                          ? t("profile.passkeys.compromisedNoteDate", { date: formatDate(p.CompromisedAt) })
                          : t("profile.passkeys.compromisedNote")}
                      </p>
                    </div>
                  )}
                  <p className="mt-1 text-xs text-dim">
                    {t("profile.passkeys.created", { date: formatDate(p.CreatedAt) })}
                    {" · "}
                    {p.LastUsedAt
                      ? t("profile.passkeys.lastUsed", { date: formatDate(p.LastUsedAt) })
                      : t("profile.passkeys.neverUsed")}
                  </p>
                </div>
                <div className="flex gap-1">
                  <Button
                    variant="danger-ghost"
                    size="icon-sm"
                    aria-label={t("profile.passkeys.removeLabel", { name: p.Name })}
                    onClick={() => { setRemoveError(null); setRemovePasswordError(null); setRemovePassword(""); setRemoveTarget(p) }}
                  >
                    <Trash2 aria-hidden="true" />
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}

        {supported ? (
          <Button
            variant="outline"
            onClick={() => { setAddError(null); setAddPasswordError(null); setAddNameError(null); setAddName(""); setAddPassword(""); setAddOpen(true) }}
          >
            {t("profile.passkeys.add")}
          </Button>
        ) : (
          <p className="text-sm text-dim">{t("profile.passkeys.unsupported")}</p>
        )}

        <ConfirmDialog
          open={addOpen}
          onCancel={() => setAddOpen(false)}
          busy={addBusy}
          busyLabel={t("common.busy.adding")}
          error={addError}
          title={t("profile.passkeys.addTitle")}
          description={t("profile.passkeys.addBody")}
          confirmLabel={t("profile.passkeys.addConfirm")}
          disabled={account.HasPassword && !addPassword}
          onConfirm={() => void add()}
        >
          <div className="space-y-2">
            <Label htmlFor="passkey-add-name">{t("profile.passkeys.name")}</Label>
            <Input
              id="passkey-add-name"
              value={addName}
              maxLength={NAME_MAX}
              placeholder={t("profile.passkeys.namePlaceholder")}
              aria-invalid={Boolean(addNameError)}
              aria-describedby={addNameError ? "passkey-add-name-error" : undefined}
              disabled={addBusy}
              onChange={(e) => { setAddName(e.target.value); setAddNameError(null) }}
            />
            {addNameError && <p id="passkey-add-name-error" role="alert" className="text-xs font-medium text-destructive">{addNameError}</p>}
          </div>
          {account.HasPassword && (
            <ReauthPasswordField
              id="passkey-add-password"
              hint={t("profile.passkeys.passwordHint")}
              value={addPassword}
              error={addPasswordError}
              onChange={(value) => { setAddPassword(value); setAddPasswordError(null) }}
              disabled={addBusy}
            />
          )}
        </ConfirmDialog>

        <ConfirmDialog
          open={removeTarget !== null}
          onCancel={() => setRemoveTarget(null)}
          tone="danger"
          busy={removeBusy}
          busyLabel={t("common.busy.removing")}
          error={removeError}
          title={t("profile.passkeys.removeTitle")}
          description={removeTarget ? <>{t("profile.passkeys.removeBody")} <b className="font-medium text-ink">{removeTarget.Name}</b></> : undefined}
          confirmLabel={t("profile.passkeys.removeConfirm")}
          disabled={account.HasPassword && !removePassword}
          onConfirm={() => void remove()}
        >
          {account.HasPassword && (
            <ReauthPasswordField
              id="passkey-remove-password"
              hint={t("profile.passkeys.passwordHint")}
              value={removePassword}
              error={removePasswordError}
              onChange={(value) => { setRemovePassword(value); setRemovePasswordError(null) }}
              disabled={removeBusy}
            />
          )}
        </ConfirmDialog>

        <RecoveryCodesDialog codes={codes} email={account.Email} onDone={() => setCodes(null)} />
    </SecurityPage>
  )
}
