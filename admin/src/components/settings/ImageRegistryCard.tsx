"use client"
import { useT } from "@/i18n/useT"
import { useRef, useState } from "react"
import {
  ERR_INVALID_SERVICE_ACCOUNT_KEY, GOOGLE_ACCOUNT, REGISTRY_PROVIDERS, checkImageRegistryNow, clearImageRegistrySettings, listImageRegistryRepositories, registryFailure, saveImageRegistrySettings,
  type ImageRegistrySettings, type RegistryProvider,
} from "@/api/imageRegistry/settings"
import { ApiError } from "@/api/client"
import { localizedError } from "@/i18n/apiError"
import { isGoogleHost, isGooglePath, isServiceAccountKey, splitGoogleRepository } from "@/lib/googleRegistry"
import { t } from "@/i18n/t"
import { Alert } from "@/components/ui/alert"
import { Button } from "@/components/ui/button"
import { FormCard } from "@ui/page/FormPage"
import { Checkbox } from "@/components/ui/checkbox"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { CardActions } from "@/components/settings/CardActions"
import { SelectMenu } from "@ui/controls/select-menu"
import { toast } from "@/components/ui/toast"
import { RegistryCheckLine } from "@/components/settings/RegistryCheckLine"

const KNOWN_REASONS = ["unauthorized", "unreachable", "rate_limited", "not_found"]

/** The inline text of a failed call: the translated registry reason when the server names one, else the catalog message. */
function failureText(err: unknown, google = false): string {
  const failure = registryFailure(err)
  if (!failure) return localizedError(err)
  const reason = t(`admin.imageRegistry.reason.${KNOWN_REASONS.includes(failure.reason) ? failure.reason : "other"}`)
  return failure.token ? t("admin.imageRegistry.failedToken", { reason, token: t(`admin.imageRegistry.${google ? "google." : ""}token.${failure.token}`) }) : t("admin.imageRegistry.failed", { reason })
}

/** Which key the server refused as no service account key. */
function refusedToken(err: ApiError): "push" | "pull" | "" {
  const token = (err.body as { Status?: { Context?: { token?: unknown } } } | null)?.Status?.Context?.token
  return token === "push" || token === "pull" ? token : ""
}

/** The error of a field stands under its control, which names it (aria-describedby: errorOf). */
function Field({ id, label, help, optional, error, className = "", children }: { id?: string; label: string; help?: string; optional?: boolean; error?: string; className?: string; children: React.ReactNode }) {
  return (
    <div className={`space-y-1 ${className}`}>
      <FieldLabel htmlFor={id} required={!optional} help={help}>{label}</FieldLabel>
      {children}
      {error && <p id={`${id}-error`} role="alert" className="mt-1 text-xs text-destructive">{error}</p>}
    </div>
  )
}

const errorOf = (id: string, error: string) => ({ "aria-invalid": error !== "" || undefined, "aria-describedby": error ? `${id}-error` : undefined })

type FieldName = "host" | "path" | "push" | "pull"

/**
 * The platform image registry: provider, account, write-only tokens and the repository picked from the list
 * the token can see (no free typing). Google Artifact Registry has no account and its repository is typed: the
 * registry address and the path under it; its tokens are the JSON keys of service accounts.
 * The save busies only its own button; tokens are never shown back.
 */
export function ImageRegistryCard({ settings, canWrite, onChange }: {
  settings: ImageRegistrySettings
  canWrite: boolean
  onChange: (next: ImageRegistrySettings) => void
}) {
  const t = useT()
  const [provider, setProvider] = useState<RegistryProvider>(settings.Provider || "dockerhub")
  const [account, setAccount] = useState(settings.Account)
  const [pushToken, setPushToken] = useState("")
  const [pullToken, setPullToken] = useState("")
  const [clearPull, setClearPull] = useState(false)
  const [picked, setRepository] = useState(settings.Repository)
  const savedGoogle = splitGoogleRepository(settings.Provider === "google" ? settings.Repository : "")
  const [host, setHost] = useState(savedGoogle.host)
  const [path, setPath] = useState(savedGoogle.path)
  // Fields the admin has left: a wrong value is named only then, not while it is being typed.
  const [left, setLeft] = useState<Partial<Record<FieldName, boolean>>>({})
  const [refusedKey, setRefusedKey] = useState<"push" | "pull" | "">("")
  const [repositories, setRepositories] = useState<string[] | null>(null)
  const [listBusy, setListBusy] = useState(false)
  const [saveBusy, setSaveBusy] = useState(false)
  const [error, setError] = useState("")
  const [info, setInfo] = useState("")
  const [disconnecting, setDisconnecting] = useState(false)
  const [disconnectBusy, setDisconnectBusy] = useState(false)
  const [disconnectError, setDisconnectError] = useState("")
  const [checkBusy, setCheckBusy] = useState(false)
  const [checkError, setCheckError] = useState("")
  const edits = useRef(0)
  // Bumped when the provider or account changes: a repository list requested before it is stale.
  const target = useRef(0)

  const disabled = !canWrite
  const google = provider === "google"
  const account_ = google ? GOOGLE_ACCOUNT : account.trim()
  const typed = { host: host.trim(), path: path.trim() }
  const repository = !google ? picked : typed.host || typed.path ? `${typed.host}/${typed.path}` : ""
  // The texts about keys instead of tokens.
  const word = (key: string) => t(`admin.imageRegistry.${google ? "google." : ""}${key}`)
  const badKey = (value: string) => google && value !== "" && !isServiceAccountKey(value)
  const wrong: Record<FieldName, boolean> = { host: !isGoogleHost(typed.host), path: !isGooglePath(typed.path), push: badKey(pushToken), pull: badKey(pullToken) }
  const googleReady = !google || !Object.values(wrong).some(Boolean)
  const fieldError = {
    host: google && left.host && typed.host && wrong.host ? t("admin.imageRegistry.google.hostError") : "",
    path: google && left.path && typed.path && wrong.path ? t("admin.imageRegistry.google.pathError") : "",
    push: (left.push && wrong.push) || refusedKey === "push" ? t("admin.imageRegistry.google.keyError") : "",
    pull: (left.pull && wrong.pull) || refusedKey === "pull" ? t("admin.imageRegistry.google.keyError") : "",
  }
  const leave = (field: FieldName) => () => setLeft((now) => ({ ...now, [field]: true }))
  const sameAccount = provider === settings.Provider && account_.toLowerCase() === settings.Account.toLowerCase()
  const dirty = provider !== (settings.Provider || "dockerhub") || account_ !== settings.Account || repository !== settings.Repository
    || pushToken !== "" || pullToken !== "" || clearPull
  // A new provider account has no stored token to reuse: a token must be typed.
  const canSave = !settings.SecretsKeyMissing && !!account_ && !!repository && googleReady && (pushToken !== "" || (sameAccount && settings.PushTokenSet))
  const repoOptions = (repositories ?? (settings.Repository ? [settings.Repository] : [])).map((value) => ({ value, label: value }))
  if (repository && !repoOptions.some((o) => o.value === repository)) repoOptions.unshift({ value: repository, label: repository })

  function edit(apply: () => void, resetRepository = false) {
    edits.current += 1
    apply()
    setError("")
    setInfo("")
    setRefusedKey("")
    if (resetRepository) { target.current += 1; setRepositories(null); setRepository(""); setClearPull(false) }
  }

  function cancel() {
    edit(() => {
      setProvider(settings.Provider || "dockerhub"); setAccount(settings.Account); setRepository(settings.Repository)
      setHost(savedGoogle.host); setPath(savedGoogle.path); setLeft({})
      setPushToken(""); setPullToken(""); setClearPull(false); setRepositories(null)
    })
    target.current += 1
  }

  async function list() {
    if (listBusy) return
    setListBusy(true)
    setError("")
    setInfo("")
    const generation = target.current
    try {
      const found = await listImageRegistryRepositories({ Provider: provider, Account: account_, Token: pushToken })
      if (generation !== target.current) return
      setRepositories(found)
      if (found.length === 0) setInfo(t("admin.imageRegistry.noRepositories"))
      else if (repository && !found.includes(repository)) setRepository("")
    } catch (err) {
      if (generation === target.current) setError(failureText(err))
    } finally {
      setListBusy(false)
    }
  }

  async function save() {
    if (saveBusy || !dirty || !canSave) return
    setSaveBusy(true)
    setError("")
    const seen = edits.current
    try {
      const next = await saveImageRegistrySettings({
        Provider: provider, Account: account_, Repository: repository,
        PushToken: pushToken, PullToken: clearPull ? "" : pullToken, ClearPullToken: clearPull,
      })
      onChange(next)
      // Typed tokens are dropped after saving, unless the admin kept typing meanwhile.
      if (edits.current === seen) { setPushToken(""); setPullToken(""); setClearPull(false); setLeft({}); setAccount(next.Account); setRepository(next.Repository) }
      toast.success(t("admin.imageRegistry.saved"))
    } catch (err) {
      const token = err instanceof ApiError && err.code === ERR_INVALID_SERVICE_ACCOUNT_KEY && refusedToken(err)
      if (token) setRefusedKey(token)
      else setError(failureText(err, google))
    } finally {
      setSaveBusy(false)
    }
  }

  // Checking only busies its own button; the form stays editable and keeps what was typed.
  async function checkNow() {
    if (checkBusy) return
    setCheckBusy(true)
    setCheckError("")
    try {
      onChange(await checkImageRegistryNow())
    } catch (err) {
      setCheckError(failureText(err, settings.Provider === "google"))
    } finally {
      setCheckBusy(false)
    }
  }

  async function disconnect() {
    setDisconnectBusy(true)
    setDisconnectError("")
    try {
      const next = await clearImageRegistrySettings()
      onChange(next)
      setDisconnecting(false)
      setProvider("dockerhub"); setAccount(""); setHost(""); setPath(""); setLeft({}); setPushToken(""); setPullToken(""); setClearPull(false); setRepository(""); setRepositories(null)
      toast.success(t("admin.imageRegistry.disconnected"))
    } catch (err) {
      setDisconnectError(failureText(err))
    } finally {
      setDisconnectBusy(false)
    }
  }

  return (
    <FormCard title={t("admin.imageRegistry.title")} help={word("note")} actions={canWrite && <>
      <CardActions dirty={dirty} canSave={canSave} busy={saveBusy} saveLabel={t("admin.imageRegistry.save")} onSave={() => void save()} onCancel={cancel} />
      {settings.Configured && <Button type="button" variant="outline" onClick={() => { setDisconnectError(""); setDisconnecting(true) }}>{t("admin.imageRegistry.disconnect")}</Button>}
    </>}>
        {settings.SecretsKeyMissing && <Alert variant="warning">{t("admin.imageRegistry.secretsKeyMissing")}</Alert>}
        {settings.Configured && pullToken === "" && !(settings.PullTokenSet && sameAccount && !clearPull) && (
          <Alert variant="warning">{word("noPullTokenWarning")}</Alert>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Field label={t("admin.imageRegistry.provider")}>
            <SelectMenu
              ariaLabel={t("admin.imageRegistry.provider")}
              className="w-full"
              value={provider}
              disabled={disabled}
              options={REGISTRY_PROVIDERS.map((value) => ({ value, label: t(`admin.imageRegistry.provider.${value}`) }))}
              onChange={(value) => {
                if (value === provider) return
                // What was typed for one provider is never sent to another.
                edit(() => { setProvider(value as RegistryProvider); setPushToken(""); setPullToken(""); setLeft({}) }, true)
              }}
            />
          </Field>
          {google ? <>
            <Field id="registry-host" label={t("admin.imageRegistry.google.host")} help={t("admin.imageRegistry.google.hostHelp")} error={fieldError.host}>
              <Input id="registry-host" value={host} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
                placeholder={t("admin.imageRegistry.google.hostPlaceholder")} {...errorOf("registry-host", fieldError.host)}
                onBlur={leave("host")} onChange={(event) => edit(() => setHost(event.target.value))} />
            </Field>
            <Field id="registry-path" className="md:col-span-2" label={t("admin.imageRegistry.repository")} help={t("admin.imageRegistry.google.pathHelp")} error={fieldError.path}>
              <Input id="registry-path" value={path} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
                placeholder={t("admin.imageRegistry.google.pathPlaceholder")} {...errorOf("registry-path", fieldError.path)}
                onBlur={leave("path")} onChange={(event) => edit(() => setPath(event.target.value))} />
            </Field>
          </> : <Field id="registry-account" label={t("admin.imageRegistry.account")}>
            <Input id="registry-account" value={account} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={t("admin.imageRegistry.accountPlaceholder")}
              onChange={(event) => edit(() => setAccount(event.target.value), true)} />
          </Field>}
          <Field id="registry-push-token" label={word("pushToken")} help={word("pushTokenHelp")} error={fieldError.push}>
            <PasswordInput writeOnly id="registry-push-token" value={pushToken} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={settings.PushTokenSet && sameAccount ? t("admin.imageRegistry.tokenSet") : word("tokenPlaceholder")}
              {...errorOf("registry-push-token", fieldError.push)} onBlur={leave("push")}
              onChange={(event) => edit(() => setPushToken(event.target.value))} />
          </Field>
          <Field optional id="registry-pull-token" label={word("pullToken")} help={word("pullTokenHelp")} error={fieldError.pull}>
            <PasswordInput writeOnly id="registry-pull-token" value={pullToken} disabled={disabled || clearPull} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={settings.PullTokenSet && sameAccount && !clearPull ? t("admin.imageRegistry.tokenSet") : word("tokenPlaceholder")}
              {...errorOf("registry-pull-token", fieldError.pull)} onBlur={leave("pull")}
              onChange={(event) => edit(() => setPullToken(event.target.value))} />
            {canWrite && settings.PullTokenSet && sameAccount && (
              <Checkbox label={word("clearPullToken")} checked={clearPull}
                onChange={(event) => edit(() => { setClearPull(event.target.checked); if (event.target.checked) setPullToken("") })} />
            )}
          </Field>
        </div>

        {!google && <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
          <Field label={t("admin.imageRegistry.repository")}>
            <SelectMenu
              ariaLabel={t("admin.imageRegistry.repository")}
              className="w-full"
              value={repository}
              disabled={disabled || repositories === null}
              placeholder={repositories === null ? t("admin.imageRegistry.repositoryPlaceholder") : t("admin.imageRegistry.repositoryPick")}
              options={repoOptions}
              onChange={(value) => edit(() => setRepository(value))}
            />
          </Field>
          {canWrite && (
            <Button type="button" variant="outline" busy={listBusy} busyLabel={t("busy.loading")} disabled={!account_} onClick={() => void list()}>{t("admin.imageRegistry.listRepositories")}</Button>
          )}
        </div>}

        {settings.Configured && (
          <div className="space-y-2" aria-label={t("admin.imageRegistry.check.title")} role="group">
            <RegistryCheckLine label={t(`admin.imageRegistry.${settings.Provider === "google" ? "google." : ""}check.push`)} check={settings.PushCheck} />
            {settings.PullTokenSet && <RegistryCheckLine label={t(`admin.imageRegistry.${settings.Provider === "google" ? "google." : ""}check.pull`)} check={settings.PullCheck} />}
            {checkError && <Alert variant="destructive">{checkError}</Alert>}
            {canWrite && (
              <Button type="button" variant="outline" busy={checkBusy} busyLabel={t("busy.checking")} onClick={() => void checkNow()}>{t("admin.imageRegistry.check.now")}</Button>
            )}
          </div>
        )}

        {error && <Alert variant="destructive">{error}</Alert>}
        {info && <Alert variant="info">{info}</Alert>}

      <ConfirmDialog
        open={disconnecting}
        onCancel={() => setDisconnecting(false)}
        tone="danger"
        title={t("admin.imageRegistry.disconnectTitle")}
        description={t("admin.imageRegistry.disconnectBody")}
        cancelLabel={t("admin.imageRegistry.cancel")}
        confirmLabel={t("admin.imageRegistry.disconnectConfirm")}
        busy={disconnectBusy} busyLabel={t("busy.disconnecting")}
        error={disconnectError}
        onConfirm={() => void disconnect()}
      />
    </FormCard>
  )
}
