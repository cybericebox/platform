"use client"
import { useT } from "@/i18n/useT"
import { useRef, useState } from "react"
import {
  ERR_INVALID_KEYS, REGISTRY_PROVIDERS, checkImageRegistryNow, clearImageRegistrySettings, listImageRegistryRepositories, registryFailure, saveImageRegistrySettings,
  type ImageRegistrySettings, type RegistryProvider,
} from "@/api/imageRegistry/settings"
import { ApiError } from "@/api/client"
import { localizedError } from "@/i18n/apiError"
import { isAccessKeyID, isRegistryHost, isRegistryPath, isSecretAccessKey, isServiceAccountKey, isTyped, splitRepository, typedAccount } from "@/lib/typedRegistry"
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

/** The texts of a registry with keys instead of tokens are its own. */
const wordKey = (provider: string, key: string) => `admin.imageRegistry.${isTyped(provider) ? `${provider}.` : ""}${key}`

/** The inline text of a failed call: the translated registry reason when the server names one, else the catalog message. */
function failureText(err: unknown, provider = ""): string {
  const failure = registryFailure(err)
  if (!failure) return localizedError(err)
  const reason = t(`admin.imageRegistry.reason.${KNOWN_REASONS.includes(failure.reason) ? failure.reason : "other"}`)
  return failure.token ? t("admin.imageRegistry.failedToken", { reason, token: t(wordKey(provider, `token.${failure.token}`)) }) : t("admin.imageRegistry.failed", { reason })
}

/** Which key the server refused as no key of the provider. */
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

type FieldName = "host" | "path" | "pushID" | "push" | "pullID" | "pull"

const TOKEN_INPUT = { autoComplete: "off", "data-1p-ignore": true, "data-lpignore": "true", spellCheck: false } as const

/**
 * The platform image registry: provider, account, write-only tokens and the repository picked from the list
 * the token can see (no free typing). Google Artifact Registry and Amazon ECR have no account and their
 * repository is typed: the registry address and the path under it. A token of Google is the JSON key of a service account,
 * one of Amazon an access key ID with its secret.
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
  const savedTyped = splitRepository(isTyped(settings.Provider) ? settings.Repository : "")
  const [host, setHost] = useState(savedTyped.host)
  const [path, setPath] = useState(savedTyped.path)
  // Amazon only: the ID half of a key; pushToken and pullToken are then its secret half.
  const [pushID, setPushID] = useState("")
  const [pullID, setPullID] = useState("")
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
  const typedAt = isTyped(provider) ? provider : null
  const amazon = provider === "amazon"
  const account_ = typedAt ? typedAccount(typedAt) : account.trim()
  const typed = { host: host.trim(), path: path.trim() }
  const repository = !typedAt ? picked : typed.host || typed.path ? `${typed.host}/${typed.path}` : ""
  const word = (key: string) => t(wordKey(provider, key))
  // What is sent as a token: Amazon joins the two halves of a key.
  const join = (id: string, secret: string) => (id.trim() || secret.trim() ? `${id.trim()}:${secret.trim()}` : "")
  const push = amazon ? join(pushID, pushToken) : pushToken
  const pull = amazon ? join(pullID, pullToken) : pullToken
  // A half of a key is wrong also when it is empty beside the other one.
  const badID = (id: string, key: string) => amazon && key !== "" && !isAccessKeyID(id.trim())
  const badKey = (value: string, key: string) => key !== "" && (amazon ? !isSecretAccessKey(value.trim()) : typedAt !== null && !isServiceAccountKey(value))
  const wrong: Record<FieldName, boolean> = {
    host: typedAt !== null && !isRegistryHost(typedAt, typed.host), path: typedAt !== null && !isRegistryPath(typedAt, typed.path),
    pushID: badID(pushID, push), push: badKey(pushToken, push), pullID: badID(pullID, pull), pull: badKey(pullToken, pull),
  }
  const typedReady = !Object.values(wrong).some(Boolean)
  const refused = (key: "push" | "pull") => refusedKey === key
  const fieldError = {
    host: left.host && typed.host && wrong.host ? word("hostError") : "",
    path: left.path && typed.path && wrong.path ? word("pathError") : "",
    pushID: amazon && ((left.pushID && wrong.pushID) || refused("push")) ? word("idError") : "",
    push: (left.push && wrong.push) || (!amazon && refused("push")) ? word("keyError") : "",
    pullID: amazon && ((left.pullID && wrong.pullID) || refused("pull")) ? word("idError") : "",
    pull: (left.pull && wrong.pull) || (!amazon && refused("pull")) ? word("keyError") : "",
  }
  const leave = (field: FieldName) => () => setLeft((now) => ({ ...now, [field]: true }))
  const sameAccount = provider === settings.Provider && account_.toLowerCase() === settings.Account.toLowerCase()
  const dirty = provider !== (settings.Provider || "dockerhub") || account_ !== settings.Account || repository !== settings.Repository
    || push !== "" || pull !== "" || clearPull
  // A new provider account has no stored token to reuse: a token must be typed.
  const canSave = !settings.SecretsKeyMissing && !!account_ && !!repository && typedReady && (push !== "" || (sameAccount && settings.PushTokenSet))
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
      setHost(savedTyped.host); setPath(savedTyped.path)
      clearKeys(); setClearPull(false); setRepositories(null)
    })
    target.current += 1
  }

  function clearKeys() {
    setPushID(""); setPushToken(""); setPullID(""); setPullToken(""); setLeft({})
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
        PushToken: push, PullToken: clearPull ? "" : pull, ClearPullToken: clearPull,
      })
      onChange(next)
      // Typed tokens are dropped after saving, unless the admin kept typing meanwhile.
      if (edits.current === seen) { clearKeys(); setClearPull(false); setAccount(next.Account); setRepository(next.Repository) }
      toast.success(t("admin.imageRegistry.saved"))
    } catch (err) {
      const token = err instanceof ApiError && ERR_INVALID_KEYS.includes(err.code ?? 0) && refusedToken(err)
      if (token) setRefusedKey(token)
      else setError(failureText(err, provider))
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
      setCheckError(failureText(err, settings.Provider))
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
      setProvider("dockerhub"); setAccount(""); setHost(""); setPath(""); clearKeys(); setClearPull(false); setRepository(""); setRepositories(null)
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
        {settings.Configured && pull === "" && !(settings.PullTokenSet && sameAccount && !clearPull) && (
          <Alert variant="warning">{word("noPullTokenWarning")}</Alert>
        )}

        {amazon && <Alert variant="warning">{t("admin.imageRegistry.amazon.lifetimeWarning")}</Alert>}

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
                edit(() => { setProvider(value as RegistryProvider); setHost(""); setPath(""); clearKeys() }, true)
              }}
            />
          </Field>
          {typedAt ? <>
            <Field id="registry-host" label={word("host")} help={word("hostHelp")} error={fieldError.host}>
              <Input id="registry-host" value={host} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
                placeholder={word("hostPlaceholder")} {...errorOf("registry-host", fieldError.host)}
                onBlur={leave("host")} onChange={(event) => edit(() => setHost(event.target.value))} />
            </Field>
            <Field id="registry-path" className="md:col-span-2" label={t("admin.imageRegistry.repository")} help={word("pathHelp")} error={fieldError.path}>
              <Input id="registry-path" value={path} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
                placeholder={word("pathPlaceholder")} {...errorOf("registry-path", fieldError.path)}
                onBlur={leave("path")} onChange={(event) => edit(() => setPath(event.target.value))} />
            </Field>
          </> : <Field id="registry-account" label={t("admin.imageRegistry.account")}>
            <Input id="registry-account" value={account} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={t("admin.imageRegistry.accountPlaceholder")}
              onChange={(event) => edit(() => setAccount(event.target.value), true)} />
          </Field>}
          {amazon && <Field id="registry-push-id" label={word("pushID")} help={word("pushIDHelp")} error={fieldError.pushID}>
            <Input id="registry-push-id" value={pushID} disabled={disabled} {...TOKEN_INPUT}
              placeholder={settings.PushTokenSet && sameAccount ? t("admin.imageRegistry.tokenSet") : word("idPlaceholder")}
              {...errorOf("registry-push-id", fieldError.pushID)} onBlur={leave("pushID")}
              onChange={(event) => edit(() => setPushID(event.target.value))} />
          </Field>}
          <Field id="registry-push-token" label={word("pushToken")} help={word("pushTokenHelp")} error={fieldError.push}>
            <PasswordInput writeOnly id="registry-push-token" value={pushToken} disabled={disabled} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={settings.PushTokenSet && sameAccount ? t("admin.imageRegistry.tokenSet") : word("tokenPlaceholder")}
              {...errorOf("registry-push-token", fieldError.push)} onBlur={leave("push")}
              onChange={(event) => edit(() => setPushToken(event.target.value))} />
          </Field>
          {amazon && <Field optional id="registry-pull-id" label={word("pullID")} help={word("pullIDHelp")} error={fieldError.pullID}>
            <Input id="registry-pull-id" value={pullID} disabled={disabled || clearPull} {...TOKEN_INPUT}
              placeholder={settings.PullTokenSet && sameAccount && !clearPull ? t("admin.imageRegistry.tokenSet") : word("idPlaceholder")}
              {...errorOf("registry-pull-id", fieldError.pullID)} onBlur={leave("pullID")}
              onChange={(event) => edit(() => setPullID(event.target.value))} />
          </Field>}
          <Field optional id="registry-pull-token" label={word("pullToken")} help={word("pullTokenHelp")} error={fieldError.pull}>
            <PasswordInput writeOnly id="registry-pull-token" value={pullToken} disabled={disabled || clearPull} autoComplete="off" data-1p-ignore data-lpignore="true" spellCheck={false}
              placeholder={settings.PullTokenSet && sameAccount && !clearPull ? t("admin.imageRegistry.tokenSet") : word("tokenPlaceholder")}
              {...errorOf("registry-pull-token", fieldError.pull)} onBlur={leave("pull")}
              onChange={(event) => edit(() => setPullToken(event.target.value))} />
            {canWrite && settings.PullTokenSet && sameAccount && (
              <Checkbox label={word("clearPullToken")} checked={clearPull}
                onChange={(event) => edit(() => { setClearPull(event.target.checked); if (event.target.checked) { setPullID(""); setPullToken("") } })} />
            )}
          </Field>
        </div>

        {!typedAt && <div className="grid items-end gap-4 md:grid-cols-[minmax(0,1fr)_auto]">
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
            <RegistryCheckLine label={t(wordKey(settings.Provider, "check.push"))} check={settings.PushCheck} />
            {settings.PullTokenSet && <RegistryCheckLine label={t(wordKey(settings.Provider, "check.pull"))} check={settings.PullCheck} />}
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
