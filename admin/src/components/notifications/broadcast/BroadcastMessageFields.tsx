"use client"
import { useT } from "@/i18n/useT"
import { useMemo } from "react"
import { Alert } from "@/components/ui/alert"
import { NotificationPreview } from "@/components/notifications/editor/NotificationPreview"
import { templateFieldError } from "@/components/notifications/editor/templateValidation"
import { ChannelsField as SharedChannelsField } from "@ui/templates/message/ChannelsField"
import { MessageFields } from "@ui/templates/message/MessageFields"
import type { VariableDef } from "@ui/templates/editor/variableUtils"
import { BROADCAST_VARIABLES } from "@/api/notifications/broadcasts"
import { broadcastSample } from "./broadcastLabels"
import { unsupportedVariables, withoutUnsupported, withoutUnsupportedBlocks } from "./broadcastTemplates"
import { hasBody, messageChannels, type BroadcastMessage } from "./broadcastMessage"

export function useBroadcastVariables(): VariableDef[] {
  const t = useT()
  return useMemo<VariableDef[]>(() => BROADCAST_VARIABLES.map((name) => ({ name, description: t(`ui.notif.broadcast.var.${name}`), example: broadcastSample(name) })), [t])
}

// Field error state shared with the page: server/explicit errors per field, and which fields were edited («required»
// shows only after a field was left or changed).
export type MessageFieldState = {
  fieldErrors: Record<string, string>
  clearField: (field: string) => void
  touch: (field: string) => void
  touched: (field: string) => boolean
}

/** Where a broadcast goes; at least one channel. */
export function ChannelsField({ value, onChange, state: { fieldErrors, clearField, touch, touched } }: { value: Pick<BroadcastMessage, "email" | "inApp">; onChange: (patch: Partial<BroadcastMessage>) => void; state: MessageFieldState }) {
  const t = useT()
  return <SharedChannelsField value={value} onChange={(patch) => { clearField("channels"); touch("channels"); onChange(patch) }}
    error={fieldErrors.channels || (messageChannels(value).length === 0 && touched("channels") ? t("ui.notif.broadcast.channelsRequired") : "")} />
}

// The message of a broadcast: the shared form with the platform's variables and checks.
export function BroadcastMessageFields({ value, onChange, state, bare }: {
  value: BroadcastMessage
  onChange: (patch: Partial<BroadcastMessage>) => void
  state: MessageFieldState
  /** One channel on a step named after it: no choice of channels, no headings. */
  bare?: boolean
}) {
  const t = useT()
  const variables = useBroadcastVariables()
  const { fieldErrors, clearField, touch, touched } = state
  return <>
    {!bare && <ChannelsField value={value} onChange={onChange} state={state} />}
    <MessageFields
      value={value}
      variables={variables}
      part={bare ? (value.email ? "email" : "inApp") : undefined}
      onLeave={(field) => touch(field)}
      onChange={(patch) => {
        for (const field of Object.keys(patch)) { clearField(field); if (field === "subject" || field === "body" || field === "title" || field === "inAppBody") touch(field) }
        onChange(patch)
      }}
      errors={{
        subject: fieldErrors.subject || templateFieldError(value.subject, variables, touched("subject")),
        preheader: templateFieldError(value.preheader, variables),
        body: fieldErrors.body || (hasBody(value.body) ? templateFieldError(value.body, variables) : touched("body") ? t("admin.notif.validation.required") : ""),
        title: fieldErrors.title || templateFieldError(value.title, variables, touched("title")),
        inAppBody: templateFieldError(value.inAppBody, variables, touched("inAppBody")),
        link: templateFieldError(value.link, variables),
      }}
    />
  </>
}

// The previews as recipients get the message (unsupported variables empty), with the warning about them.
export function BroadcastMessagePreview({ value }: { value: BroadcastMessage }) {
  const t = useT()
  const variables = useBroadcastVariables()
  const previewValues = useMemo(() => Object.fromEntries(variables.map((variable) => [variable.name, variable.example ?? ""])), [variables])
  const { email, inApp, subject, preheader, body, title, inAppBody, link } = value
  // Template variables the broadcast cannot fill: flagged here and empty in the previews.
  const unsupported = useMemo(() => unsupportedVariables([
    ...(email ? [subject, preheader, body] : []),
    ...(inApp ? [title, inAppBody, link] : []),
  ]), [email, inApp, subject, preheader, body, title, inAppBody, link])
  const shown = useMemo(() => ({
    subject: withoutUnsupported(subject), preheader: withoutUnsupported(preheader), body: withoutUnsupportedBlocks(body),
    title: withoutUnsupported(title), inAppBody: withoutUnsupported(inAppBody), link: withoutUnsupported(link),
  }), [subject, preheader, body, title, inAppBody, link])
  return (
    <>
      {unsupported.length > 0 && (
        <Alert variant="warning" className="m-4 shrink-0">
          {t("ui.notif.broadcast.template.unsupportedNames", { names: unsupported.join(", ") })}
        </Alert>
      )}
      <NotificationPreview
        email={email ? { notificationType: "broadcast", subject: shown.subject, preheader: shown.preheader, body: shown.body, styling: {} } : undefined}
        inApp={inApp ? { title: shown.title, body: shown.inAppBody, link: shown.link, icon: "bell", tone: "neutral", accentColor: "", surface: "inbox", autoDismissMs: null, actions: [], previewValues } : undefined}
      />
    </>
  )
}
