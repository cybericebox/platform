"use client"

import { useId } from "react"
import { useT } from "@/i18n/useT"
import { useUrlState } from "@/lib/useUrlState"
import { useAnalyticsResource } from "@/components/analytics"
import { EMPTY_MAIL } from "@/components/analytics/emptyReports"
import { FieldHelp } from "@/components/ui/field-help"
import { Switch } from "@/components/ui/switch"
import { notifChannelLabel } from "@/utils/notifType"
import { ErrorsBlock } from "./ErrorsBlock"
import { KeyTableBlock } from "./KeyTableBlock"
import { TableFilters } from "./TableFilters"
import { transportLabel, typeLabel } from "./labels"
import type { MailChannel, MailData, MailOptions } from "./types"

const CHANNELS: MailChannel[] = ["email", "in_app"]
const P = "admin.platformAnalytics.mail."
const list = (value: string) => value.split(",").filter(Boolean)

/** «By type»: channel, transport and the test sends are its own; the filters live in the address, so a link carries them. */
export function TypeTable({ options }: { options: MailOptions }) {
  const t = useT()
  const testsID = useId()
  const [url, setUrl] = useUrlState({ channel: "", transport: "", tests: "" })
  const channel = list(url.channel)
  const transport = list(url.transport)
  const params = { channel, transport, includeTests: url.tests === "1" ? "true" : undefined }
  const { data, loading, error, reload } = useAnalyticsResource<MailData>("mail", params, { defaults: EMPTY_MAIL })
  const filtered = channel.length + transport.length > 0 || url.tests === "1"
  return <KeyTableBlock res={{ data, loading, error, reload }} params={params} title={t(P + "byType.title")} hint={t(P + "byType.hint")} table="by_type" keyHeader={t(P + "col.type")} label={typeLabel} searchLabel={t(P + "byType.search")} rows={data?.ByType}
    onReset={filtered ? () => setUrl({ channel: "", transport: "", tests: "" }) : undefined}
    toolbar={<>
      <TableFilters chosenValues={{ channel, transport }} onChange={(next) => setUrl({ channel: next.channel.join(), transport: next.transport.join() })} choices={[
        { key: "channel", values: CHANNELS.map((value) => ({ value, label: notifChannelLabel(value) })) },
        { key: "transport", values: options.Transports.map((value) => ({ value, label: transportLabel(value) })) },
      ]} />
      <span className="inline-flex items-center gap-1.5"><label htmlFor={testsID} className="inline-flex items-center gap-2 text-sm text-foreground">
        <Switch id={testsID} checked={url.tests === "1"} onCheckedChange={(on) => setUrl({ tests: on ? "1" : "" })} />
        {t(P + "filters.includeTests")}
      </label>
      <FieldHelp text={t(P + "filters.includeTestsHint")} /></span>
    </>} />
}

/** Failure reasons of letters: by transport and type. */
export function ErrorsTable({ options }: { options: MailOptions }) {
  const [url, setUrl] = useUrlState({ errorTransport: "", type: "" })
  const transport = list(url.errorTransport)
  const type = list(url.type)
  const params = { transport, type }
  const { data, loading, error, reload } = useAnalyticsResource<MailData>("mail", params, { defaults: EMPTY_MAIL })
  return <ErrorsBlock res={{ data, loading, error, reload }} params={params}
    onReset={transport.length + type.length ? () => setUrl({ errorTransport: "", type: "" }) : undefined}
    toolbar={<TableFilters chosenValues={{ transport, type }} onChange={(next) => setUrl({ errorTransport: next.transport.join(), type: next.type.join() })} choices={[
      { key: "transport", values: options.Transports.map((value) => ({ value, label: transportLabel(value) })) },
      { key: "type", values: options.Types.map((value) => ({ value, label: typeLabel(value) })) },
    ]} />} />
}
