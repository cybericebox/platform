"use client"
import { useT } from "@/i18n/useT"
import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { BookmarkPlus } from "lucide-react"
import { ApiError } from "@/api/client"
import { broadcastAudienceCount, getBroadcast, sendBroadcast, type BroadcastChannel } from "@/api/notifications/broadcasts"
import { Button } from "@/components/ui/button"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { FieldLabel } from "@/components/ui/field-label"
import { FieldValidation } from "@/components/ui/field-validation"
import { Spinner } from "@/components/ui/spinner"
import { Wizard, type WizardStep } from "@/components/ui/wizard"
import { localizedError } from "@/i18n/apiError"
import { AudiencePicker, EMPTY_AUDIENCE, audienceComplete, audienceFromBroadcast, audienceToApi, type AudienceState } from "./AudiencePicker"
import { BroadcastMessageFields, BroadcastMessagePreview, ChannelsField, type MessageFieldState } from "./BroadcastMessageFields"
import { emptyMessage, messageChannels, messageComplete, messageContent, messageFromBroadcast, type BroadcastMessage } from "./broadcastMessage"
import { withTemplate, type BroadcastTemplate } from "./broadcastTemplates"
import { PreviewPanel } from "@/components/notifications/editor/TemplateFrame"
import { SaveTemplateDialog } from "./SaveTemplateDialog"
import { TemplateList } from "./TemplateList"

const COUNT_DEBOUNCE_MS = 400
const LIST = "/notifications/broadcasts"
/** The server's refusals that belong to a field, by the text of the refusal. */
const FIELD_OF: Record<string, string> = {
  "Email subject is required": "subject", "Email body is required": "body", "In-app title is required": "title",
  "Select at least one channel": "channels", "Unsupported channel": "channels",
}
const INVALID = 20221
const NOBODY = 20222

/** A new broadcast step by step: where it goes and what it starts from, the message of each channel with its preview, who gets it. */
export function BroadcastCompose() {
  const t = useT()
  const router = useRouter()
  const [message, setMessage] = useState<BroadcastMessage>(emptyMessage)
  const set = (patch: Partial<BroadcastMessage>) => setMessage((current) => ({ ...current, ...patch }))
  const [template, setTemplate] = useState("")
  const [audience, setAudience] = useState<AudienceState>(EMPTY_AUDIENCE)
  // The count belongs to the audience it was fetched for; a changed audience shows the loader again.
  const [counted, setCounted] = useState<{ key: string; count: number | null } | null>(null)
  const [countReload, setCountReload] = useState(0)
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [saveTemplateOpen, setSaveTemplateOpen] = useState(false)
  // A template chosen over existing content waits here for the replacement to be confirmed.
  const [pendingTemplate, setPendingTemplate] = useState<BroadcastTemplate | null>(null)
  const [sending, setSending] = useState(false)
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})
  const [touched, setTouched] = useState<ReadonlySet<string>>(() => new Set())
  const touch = (...fields: string[]) => setTouched((current) => fields.every((field) => current.has(field)) ? current : new Set([...current, ...fields]))
  const clearField = (field: string) => setFieldErrors((current) => ({ ...current, [field]: "" }))
  const state: MessageFieldState = { fieldErrors, clearField, touch, touched: (field) => touched.has(field) }
  const [sendError, setSendError] = useState("")

  // "Copy broadcast": ?copy=<id> fills the wizard with an earlier broadcast (message and audience); it is a new one to send.
  const [copyFailed, setCopyFailed] = useState(false)
  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("copy")
    if (!id) return
    let active = true
    getBroadcast(id)
      .then((source) => { if (active) { setMessage(messageFromBroadcast(source)); setAudience(audienceFromBroadcast(source)) } })
      .catch(() => { if (active) setCopyFailed(true) })
    return () => { active = false }
  }, [])

  // The channels are the person's choice: a template fills only their texts.
  function applyTemplate(next: BroadcastTemplate) {
    setMessage((current) => ({ ...withTemplate(current, { ...next, email: current.email ? next.email : undefined, inApp: current.inApp ? next.inApp : undefined }), email: current.email, inApp: current.inApp }))
    setTemplate(next.type)
  }
  function pickTemplate(next: BroadcastTemplate | null) {
    if (!next) { setTemplate(""); return }
    const { subject, preheader, body, title, inAppBody, link } = message
    const filled = (message.email && (subject.trim() !== "" || preheader.trim() !== "" || body.length > 0)) || (message.inApp && (title.trim() !== "" || inAppBody.trim() !== "" || link.trim() !== ""))
    if (filled) setPendingTemplate(next)
    else applyTemplate(next)
  }

  const complete = audienceComplete(audience)
  const audienceKey = JSON.stringify(audienceToApi(audience))

  // Live recipient count: debounced, superseded requests are aborted.
  useEffect(() => {
    if (!complete) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      broadcastAudienceCount(JSON.parse(audienceKey), controller.signal).then(
        (res) => { if (!controller.signal.aborted) setCounted({ key: audienceKey, count: res.Count }) },
        () => { if (!controller.signal.aborted) setCounted({ key: audienceKey, count: null }) },
      )
    }, COUNT_DEBOUNCE_MS)
    return () => { clearTimeout(timer); controller.abort() }
  }, [audienceKey, complete, countReload])

  const current = complete && counted?.key === audienceKey ? counted : null
  const count = current?.count ?? null
  const countError = current !== null && current.count === null
  // Each channel has its own step with its own preview.
  const both = message.email && message.inApp
  const part = { email: { ...message, inApp: false }, in_app: { ...message, email: false } }
  const checkPart = (channel: BroadcastChannel) => { touch(...(channel === "email" ? ["subject", "body"] : ["title", "inAppBody"])); return messageComplete(part[channel]) }
  const partStep = (channel: BroadcastChannel, index: number): WizardStep => ({ key: channel, title: t(`ui.notif.broadcast.channel.${channel}`), number: both ? `2.${index + 1}` : "2", check: () => checkPart(channel),
    content: <div className="grid min-h-0 flex-1 grid-cols-1 gap-6 xl:grid-cols-[minmax(0,1fr)_minmax(400px,45%)]">
      <div className="min-w-0 space-y-6 xl:min-h-0 xl:overflow-y-auto xl:pr-1"><BroadcastMessageFields bare value={part[channel]} onChange={set} state={state} /></div>
      <PreviewPanel><BroadcastMessagePreview value={part[channel]} /></PreviewPanel>
    </div> })

  const goTo = (field: string) => field === "channels" ? "start" : field === "audience" ? "audience" : field === "subject" || field === "body" ? "email" : "in_app"
  const [step, setStep] = useState<string | undefined>()

  async function send() {
    setSending(true)
    setSendError("")
    try {
      const created = await sendBroadcast({ ...messageContent(message), Audience: audienceToApi(audience) })
      router.push(`${LIST}/detail?id=${encodeURIComponent(created.ID)}`)
    } catch (cause) {
      const code = cause instanceof ApiError ? cause.code : undefined
      const text = cause instanceof ApiError ? (cause.body as { Status?: { Message?: string } } | null)?.Status?.Message ?? cause.message : ""
      const field = code === NOBODY ? "audience" : code === INVALID ? FIELD_OF[text] ?? (/role|user|event|group|filter/i.test(text) ? "audience" : undefined) : undefined
      if (field) {
        const fieldText = field === "audience" ? t(code === NOBODY ? "ui.notif.broadcast.count.zero" : "ui.notif.broadcast.audience.incomplete") : field === "channels" ? t("ui.notif.broadcast.channelsRequired") : field === "body" ? t("admin.notif.validation.required") : t("ui.notif.broadcast.textInvalid", { max: 200 })
        setFieldErrors((errors) => ({ ...errors, [field]: fieldText }))
        setConfirmOpen(false)
        setStep(goTo(field))
      } else setSendError(localizedError(cause))
      setSending(false)
    }
  }

  const steps: WizardStep[] = [
    { key: "start", title: t("ui.notif.broadcast.step.start"), check: () => { touch("channels"); return messageChannels(message).length > 0 }, content: <div className="flex min-h-0 flex-1 flex-col gap-4">
      {copyFailed && <p role="alert" className="text-sm text-destructive">{t("ui.notif.broadcast.copyError")}</p>}
      <ChannelsField value={message} onChange={(patch) => { set(patch); setTemplate("") }} state={state} />
      <div className="flex min-h-0 flex-1 flex-col gap-0">
        <FieldLabel help={t("ui.notif.broadcast.template.help")}>{t("ui.notif.broadcast.template.start")}</FieldLabel>
        <TemplateList channels={message} value={template} onPick={pickTemplate} />
      </div>
    </div> },
    ...messageChannels(message).map(partStep),
    { key: "audience", title: t("ui.notif.broadcast.audience.title"), number: "3", content: <div data-wizard-fit className="flex min-h-0 flex-1 flex-col gap-3">
      <FieldValidation className="flex min-h-0 flex-1 flex-col" label={t("ui.notif.broadcast.audience.title")} error={fieldErrors.audience || (complete && count === 0 ? t("ui.notif.broadcast.count.zero") : "")}>
        <AudiencePicker value={audience} onChange={(value) => { clearField("audience"); setAudience(value) }} />
      </FieldValidation>
      <div className="flex min-h-6 shrink-0 items-center gap-2 text-sm" aria-live="polite">
        {!complete ? <span className="text-muted-foreground">{t("ui.notif.broadcast.audience.incomplete")}</span>
          : countError ? <><span className="text-destructive">{t("ui.notif.broadcast.count.error")}</span><Button type="button" variant="outline" onClick={() => { setCounted(null); setCountReload((n) => n + 1) }}>{t("error.load.retry")}</Button></>
          : count === null ? <Spinner size="sm" label={t("ui.notif.broadcast.count.loading")} />
          : <span className="font-medium text-foreground">{t("ui.notif.broadcast.count.value", { count })}</span>}
      </div>
    </div> },
  ]

  return <>
    <Wizard wide title={t("ui.notif.broadcast.new")} steps={steps} at={step} submitLabel={t("ui.notif.broadcast.confirm.action")} busy={false} busyLabel={t("busy.sending")}
      dirty={[message.subject, message.preheader, message.title, message.inAppBody, message.link].some((text) => text.trim() !== "") || message.body.length > 0 || JSON.stringify(audience) !== JSON.stringify(EMPTY_AUDIENCE)}
      extra={messageComplete(message) && <Button type="button" variant="outline" onClick={() => setSaveTemplateOpen(true)}><BookmarkPlus className="h-4 w-4" aria-hidden="true" />{t("admin.notif.customTpl.saveAs.action")}</Button>}
      onClose={() => router.push(LIST)}
      onSubmit={async () => {
        setStep(undefined)
        const unfinished = messageChannels(message).find((channel) => !checkPart(channel))
        if (unfinished) return unfinished
        if (complete && (count ?? 0) > 0) { setSendError(""); setConfirmOpen(true) }
        else if (!complete) setFieldErrors((errors) => ({ ...errors, audience: t("ui.notif.broadcast.audience.required") }))
      }} />
    <ConfirmDialog
      open={pendingTemplate !== null}
      onCancel={() => setPendingTemplate(null)}
      title={t("ui.notif.broadcast.template.replace.title")}
      description={t("ui.notif.broadcast.template.replace.body", { name: pendingTemplate?.label ?? "" })}
      confirmLabel={t("ui.notif.broadcast.template.replace.action")}
      onConfirm={() => { if (pendingTemplate) applyTemplate(pendingTemplate); setPendingTemplate(null) }}
    />
    <ConfirmDialog
      open={confirmOpen}
      onCancel={() => setConfirmOpen(false)}
      title={t(count === 1 ? "ui.notif.broadcast.confirm.titleOne" : "ui.notif.broadcast.confirm.title", { count: count ?? 0 })}
      description={t("ui.notif.broadcast.confirm.body")}
      confirmLabel={t("ui.notif.broadcast.confirm.action")}
      busy={sending} busyLabel={t("busy.sending")}
      error={sendError}
      onConfirm={() => void send()}
    />
    <SaveTemplateDialog open={saveTemplateOpen} message={message} onClose={() => setSaveTemplateOpen(false)} />
  </>
}
