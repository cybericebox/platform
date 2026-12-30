"use client"

import { useId, useState, type FormEvent } from "react"
import { useT } from "@host/i18n/useT"
import { Button } from "@host/components/ui/button"
import { Input } from "@host/components/ui/input"
import { Checkbox } from "@host/components/ui/checkbox"
import { FormDialog } from "@host/components/ui/form-dialog"

export type TestVariable = { Name: string; Description: string; Default: string }
export type TestChannel = { value: string; label: string }

type Props = {
  title: string
  /** One line about what is sent and to whom. */
  note?: string
  variables: TestVariable[]
  /** A site that sends one channel at a time passes none. */
  channels?: TestChannel[]
  onClose: () => void
  /** Sends to the person themselves; a thrown error stays in the dialog as the text of `errorText`. */
  onSend: (values: Record<string, string>, channels: string[]) => Promise<void>
  errorText: (failure: unknown) => string
}

// “Send a test to myself”: the sample values of the variables, folded away until somebody wants other ones.
export function TestSendDialog({ title, note, variables, channels = [], onClose, onSend, errorText }: Props) {
  const t = useT()
  const id = useId()
  const [values, setValues] = useState<Record<string, string>>(() => Object.fromEntries(variables.map((variable) => [variable.Name, variable.Default])))
  const [chosen, setChosen] = useState<string[]>(() => channels.map((channel) => channel.value))
  const [open, setOpen] = useState(false)
  const [sending, setSending] = useState(false)
  const [error, setError] = useState("")

  async function send(submit: FormEvent<HTMLFormElement>) {
    submit.preventDefault()
    if (sending) return
    setSending(true)
    setError("")
    try {
      await onSend(values, chosen)
      onClose()
    } catch (failure) {
      setError(errorText(failure))
      setSending(false)
    }
  }

  return <FormDialog title={title} description={note} busy={sending} onClose={onClose}
    footer={<>
      <Button type="button" variant="outline" disabled={sending} onClick={onClose}>{t("ui.templateTest.cancel")}</Button>
      <Button type="submit" form={`${id}-form`} busy={sending} busyLabel={t("ui.templateTest.sending")} disabled={channels.length > 0 && chosen.length === 0}>{t("ui.templateTest.send")}</Button>
    </>}>
    <form method="post" id={`${id}-form`} className="flex flex-col gap-4" onSubmit={send} noValidate>
      {channels.length > 1 && <div role="group" aria-label={t("ui.templateTest.channels")} className="flex flex-col gap-2">
        {channels.map((channel) => <Checkbox key={channel.value} label={channel.label} checked={chosen.includes(channel.value)}
          onChange={() => setChosen((current) => current.includes(channel.value) ? current.filter((value) => value !== channel.value) : [...current, channel.value])} />)}
      </div>}
      {variables.length > 0 && <div>
        <button type="button" aria-expanded={open} onClick={() => setOpen((value) => !value)} className="text-sm font-medium hover:underline">
          {t("ui.templateTest.variables", { count: variables.length })}
        </button>
        {open && <div className="mt-3 grid gap-3 sm:grid-cols-2">
          {variables.map((variable) => <div key={variable.Name} className="flex flex-col gap-1">
            <label htmlFor={`${id}-${variable.Name}`} className="text-sm font-medium">{variable.Description || variable.Name}</label>
            <Input id={`${id}-${variable.Name}`} value={values[variable.Name] ?? ""} maxLength={2000}
              onChange={(event) => setValues((current) => ({ ...current, [variable.Name]: event.target.value }))} />
          </div>)}
        </div>}
      </div>}
      {error && <p role="alert" className="text-sm" style={{ color: "var(--ib-danger)" }}>{error}</p>}
    </form>
  </FormDialog>
}
