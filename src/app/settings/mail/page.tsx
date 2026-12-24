"use client"
import { useT } from "@/i18n/useT"
import { useCachedState } from "@/lib/pageCache"
import { ApiError } from "@/api/client"
import { FieldValidation } from "@/components/ui/field-validation"
import { useCallback, useEffect, useRef, useState } from "react"
import { MAIL_NAME_MAX, getMailSettings, isValidEmail, isValidSendingDomain, saveMailIdentity, type MailFieldSource, type MailSettings } from "@/api/mail/settings"
import { localizedError } from "@/i18n/apiError"
import { t } from "@/i18n/t"
import { NoAccess } from "@/components/rbac/NoAccess"
import { PageHeader } from "@/components/ui/page-header"
import { RequirePermission } from "@/components/rbac/RequirePermission"
import { MailFooterCard } from "@/components/settings/MailFooterCard"
import { MailProvidersCard } from "@/components/settings/MailProvidersCard"
import { SettingsTabs } from "@/components/settings/SettingsTabs"
import { useRole } from "@/lib/useRole"
import { CardActions } from "@/components/settings/CardActions"
import { sameTemplateValue } from "@/lib/templateEditorState"
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card"
import { FieldHelp } from "@/components/ui/field-help"
import { Input } from "@/components/ui/input"
import { LoadingArea } from "@/components/ui/spinner"
import { LoadError } from "@/components/ui/load-error"

type IdentityForm = { SenderName: string; SenderAddress: string; ReplyToName: string; ReplyToAddress: string; SendingDomain: string }

function identityFrom(settings: MailSettings): IdentityForm {
  const { Sender, ReplyTo } = settings.Identity
  return { SenderName: Sender.Name, SenderAddress: Sender.Address, ReplyToName: ReplyTo.Name, ReplyToAddress: ReplyTo.Address, SendingDomain: settings.SavedSendingDomain }
}

function identityInput(form: IdentityForm) {
  return {
    Sender: { Name: form.SenderName.trim(), Address: form.SenderAddress.trim() },
    ReplyTo: { Name: form.ReplyToName.trim(), Address: form.ReplyToAddress.trim() },
    SendingDomain: form.SendingDomain.trim().toLowerCase(),
  }
}

function validateIdentity(form: IdentityForm): Partial<Record<keyof IdentityForm, string>> {
  const errors: Partial<Record<keyof IdentityForm, string>> = {}
  for (const key of ["SenderName", "ReplyToName"] as const) if (form[key].trim().length > MAIL_NAME_MAX) errors[key] = t("admin.mail.error.nameTooLong", { max: MAIL_NAME_MAX })
  for (const key of ["SenderAddress", "ReplyToAddress"] as const) if (!isValidEmail(form[key].trim())) errors[key] = t("admin.mail.error.emailInvalid")
  if (!isValidSendingDomain(form.SendingDomain.trim().toLowerCase())) errors.SendingDomain = t("admin.mail.error.domainInvalid")
  return errors
}

export default function Page() {
  const t = useT()
  const { can } = useRole()
  const allowed = can("platform.settings.read")
  const canWrite = can("platform.settings.write")
  const [settings, setSettings] = useCachedState<MailSettings | null>("settings:mail", null)
  const identityEdits = useRef(0)
  const [identity, setIdentity] = useState<IdentityForm | null>(() => (settings ? identityFrom(settings) : null))
  const [loadError, setLoadError] = useState<{ cause: unknown } | null>(null)
  const [validated, setValidated] = useState(false)
  const [domainError, setDomainError] = useState("")
  const fields = validated && identity ? validateIdentity(identity) : {}
  const [error, setError] = useState("")
  const [notice, setNotice] = useState("")
  // The save busies only its own button: nothing else on the page is disabled while it runs.
  const [identityBusy, setIdentityBusy] = useState(false)
  const identityDirty = !!identity && !!settings && !sameTemplateValue(identityInput(identity), identityInput(identityFrom(settings)))

  const apply = useCallback((next: MailSettings) => {
    setSettings(next)
    // The kept settings may already be in the form: a quiet refresh never overwrites what was typed since.
    if (identityEdits.current === 0) setIdentity(identityFrom(next))
  }, [setSettings])

  const load = useCallback(async () => {
    setLoadError(null)
    try {
      apply(await getMailSettings())
    } catch (cause) {
      setLoadError({ cause })
    }
  }, [apply])

  useEffect(() => { if (allowed) queueMicrotask(() => void load()) }, [allowed, load])

  function changeIdentity<K extends keyof IdentityForm>(key: K, value: IdentityForm[K]) {
    identityEdits.current += 1
    if (key === "SendingDomain") setDomainError("")
    setIdentity((current) => current && { ...current, [key]: value })
    setNotice("")
  }

  function cancelIdentity() {
    if (!settings) return
    identityEdits.current = 0
    setIdentity(identityFrom(settings))
    setValidated(false)
    setDomainError("")
    setError("")
  }

  function saveIdentity() {
    if (!identity || identityBusy || !identityDirty) return
    const invalid = validateIdentity(identity)
    setError("")
    setValidated(true)
    setDomainError("")
    if (Object.keys(invalid).length) return
    setIdentityBusy(true)
    setError("")
    setNotice("")
    const seen = identityEdits.current
    saveMailIdentity(identityInput(identity)).then((next) => {
      // Only the sender part is refreshed: the providers and footer save independently.
      setSettings((current) => current && { ...current, Identity: next.Identity, Effective: next.Effective,
        SendingDomain: next.SendingDomain, SavedSendingDomain: next.SavedSendingDomain,
        EnvSendingDomain: next.EnvSendingDomain, Sources: next.Sources })
      if (identityEdits.current === seen) setIdentity(identityFrom(next))
      setNotice(t("admin.mail.identitySaved"))
    }).catch((err) => { if (err instanceof ApiError && err.code === 22106) setDomainError(localizedError(err)); else setError(localizedError(err)) }).finally(() => setIdentityBusy(false))
  }

  // A failed instant change of the providers list re-reads the settings: only the list is replaced, the sender form keeps its edits.
  const reloadProviders = useCallback(async () => {
    const next = await getMailSettings()
    setSettings((current) => current && { ...current, Providers: next.Providers })
  }, [setSettings])

  const disabled = !canWrite
  const effective = settings?.Effective
  const sendingDomain = settings?.SendingDomain || ""

  return (
    <RequirePermission
      perm="platform.settings.read"
      fallback={<NoAccess message={t("admin.settings.noAccess")} />}
    >
      <div className="flex min-h-full flex-col gap-5">
        <PageHeader title={t("admin.mail.title")} />
        <SettingsTabs />

        {loadError ? (
          <LoadError message={t("admin.mail.loadError")} error={loadError.cause} onRetry={() => void load()} className="flex-1" />
        ) : !settings || !identity || !effective ? (
          <LoadingArea className="flex-1" label={t("admin.loading")} />
        ) : (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="text-base">{t("admin.mail.addressesTitle")}</CardTitle>
              </CardHeader>
              <CardContent className="space-y-6">
                <section className="space-y-2">
                  <SectionTitle id="mail-sending-domain-title" title={t("admin.mail.sendingDomain")} help={`${withSource(t("admin.mail.sendingDomainHelp"), settings.Sources.SendingDomain, "SMTP_SENDER_EMAIL")} ${t("admin.mail.eventSenderHint", { domain: sendingDomain || t("admin.mail.domainPlaceholder") })}`} />
                  <FieldValidation label={t("admin.mail.sendingDomain")} error={fields.SendingDomain || domainError}><div className="grid gap-4 md:grid-cols-2"><Input id="mail-sending-domain" aria-labelledby="mail-sending-domain-title" value={identity.SendingDomain} onChange={(event) => changeIdentity("SendingDomain", event.target.value)} disabled={disabled} placeholder={settings.EnvSendingDomain || t("admin.mail.domainPlaceholder")} autoComplete="off" spellCheck={false} /></div></FieldValidation>
                </section>
                <section className="space-y-2">
                  <SectionTitle title={t("admin.mail.senderTitle")} help={t("admin.mail.senderDescription")} />
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field error={fields.SenderName} id="mail-sender-name" label={t("admin.mail.senderName")} help={withSource(t("admin.mail.senderNameHelp"), settings.Sources.SenderName, "SMTP_SENDER_NAME")}><Input id="mail-sender-name" value={identity.SenderName} maxLength={MAIL_NAME_MAX} onChange={(event) => changeIdentity("SenderName", event.target.value)} disabled={disabled} placeholder={effective.Sender.Name} autoComplete="off" /></Field>
                    <Field error={fields.SenderAddress} id="mail-sender-address" label={t("admin.mail.senderAddress")} help={withSource(t("admin.mail.senderAddressHelp"), settings.Sources.SenderAddress, "SMTP_SENDER_EMAIL")}><Input id="mail-sender-address" type="email" value={identity.SenderAddress} onChange={(event) => changeIdentity("SenderAddress", event.target.value)} disabled={disabled} placeholder={effective.Sender.Address} autoComplete="off" /></Field>
                  </div>
                </section>
                <section className="space-y-2">
                  <SectionTitle title={t("admin.mail.replyToTitle")} help={t("admin.mail.replyToHelp")} />
                  <div className="grid gap-4 md:grid-cols-2">
                    <Field error={fields.ReplyToName} id="mail-reply-to-name" label={t("admin.mail.replyToName")} help={withSource(t("admin.mail.replyToNameHelp"), settings.Sources.ReplyToName, "SMTP_REPLY_TO_NAME")}><Input id="mail-reply-to-name" value={identity.ReplyToName} maxLength={MAIL_NAME_MAX} onChange={(event) => changeIdentity("ReplyToName", event.target.value)} disabled={disabled} placeholder={effective.ReplyTo.Name} autoComplete="off" /></Field>
                    <Field error={fields.ReplyToAddress} id="mail-reply-to-address" label={t("admin.mail.replyToAddress")} help={withSource(t("admin.mail.replyToAddressHelp"), settings.Sources.ReplyToAddress, "SMTP_REPLY_TO_EMAIL")}><Input id="mail-reply-to-address" type="email" value={identity.ReplyToAddress} onChange={(event) => changeIdentity("ReplyToAddress", event.target.value)} disabled={disabled} placeholder={effective.ReplyTo.Address} autoComplete="off" /></Field>
                  </div>
                </section>
                {error && <p role="alert" className="rounded-md bg-[var(--ib-danger-bg)] p-3 text-sm text-[var(--ib-danger)]">{error}</p>}
                {notice && <p role="status" className="rounded-md bg-[var(--ib-ok-bg)] p-3 text-sm text-foreground">{notice}</p>}
                <RequirePermission perm="platform.settings.write">
                  <CardActions dirty={identityDirty} busy={identityBusy} saveLabel={t("admin.mail.save")} onSave={saveIdentity} onCancel={cancelIdentity} />
                </RequirePermission>
              </CardContent>
            </Card>

            <MailFooterCard footer={settings.Footer} canWrite={canWrite} onSaved={(next) => setSettings((current) => current && { ...current, Footer: next.Footer })} />

            <MailProvidersCard settings={settings} canWrite={canWrite} update={setSettings} reload={reloadProviders} />

          </>
        )}
      </div>

    </RequirePermission>
  )
}

// A field tooltip: what the field is, then where its current value comes from.
function withSource(help: string, source: MailFieldSource, envName: string): string {
  return t("admin.mail.fieldHelp", { help, source: t(`admin.mail.fieldSource.${source}`, { name: envName }) })
}

function SectionTitle({ id, title, help }: { id?: string; title: string; help: string }) {
  return <h3 id={id} className="flex items-center gap-1.5 text-sm font-semibold text-foreground">{title}<FieldHelp text={help} /></h3>
}

function Field({ id, label, help, required, children, error }: { id: string; label: string; help?: string; required?: boolean; children: React.ReactNode; error?: string }) {
  return (
    <div className="space-y-1.5">
      <div className="flex items-center gap-1.5">
        <label htmlFor={id} className="block text-sm font-medium">{label}</label>
        {required && <span aria-hidden="true" className="-ml-1 text-sm text-destructive">*</span>}
        {help && <FieldHelp text={help} />}
      </div>
      <FieldValidation label={label} error={error}>{children}</FieldValidation>
    </div>
  )
}
