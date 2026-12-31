"use client"

import { useState } from "react"
import { ApiError } from "@/api/client"
import { checkBrainInference, checkBrainRole, setBrainInference, setBrainRole, type BrainInference, type BrainInferenceCheck, type BrainProtocol } from "@/api/brain"
import { Field } from "@/components/agents/AgentDialogs"
import { Button } from "@/components/ui/button"
import { FormDialog } from "@/components/ui/form-dialog"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Segmented } from "@/components/ui/segmented"
import { toast } from "@/components/ui/toast"
import { localizedError } from "@/i18n/apiError"
import { useT } from "@/i18n/useT"
import { draftOf, draftProblems, keyStored, mainChange, moved, roleValue, type Draft } from "./modelForm"

/** The code of a change somebody else was faster with. */
const TAKEN = 73631
const REASONS = ["PROTOCOL_REQUIRED", "ADDRESS_REQUIRED", "ADDRESS_INVALID", "ADDRESS_NOT_ALLOWED", "KEY_REQUIRED", "KEY_INVALID", "MODEL_REQUIRED", "MODEL_INVALID", "PRESET_INVALID", "ROLE_UNKNOWN"] as const
type Refused = Partial<Record<"BaseURL" | "AccessKey" | "Model", string>>

/** One model: the main one (role null) or that of one role. The same fields for each. */
export function ModelDialog({ now, role, name, help, removable, taken, onClose, onDone, onStale, onRemove }: {
  now: BrainInference
  role: string | null
  name: string
  help: string | null
  removable: boolean
  /** The values shown were saved by somebody else while the form was open. */
  taken: boolean
  onClose: () => void
  onDone: (next: BrainInference) => void
  onStale: () => void
  onRemove: () => void
}) {
  const t = useT()
  const [draft, setDraft] = useState<Draft>(() => draftOf(now, role))
  const [checked, setChecked] = useState(false)
  const [refused, setRefused] = useState<Refused>({})
  const [result, setResult] = useState<BrainInferenceCheck | null>(null)
  const [checking, setChecking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState(taken ? t("admin.brain.models.taken") : "")
  const problems = draftProblems(draft)
  const shown = (field: "BaseURL" | "Model") => refused[field] || (checked && problems[field] ? t(problems[field] === "https" ? "admin.brain.models.https" : "admin.brain.models.required") : "")
  const stored = keyStored(now, role)

  function patch(next: Partial<Draft>) {
    setDraft((old) => ({ ...old, ...next }))
    setRefused({})
    setResult(null)
    setError("")
  }

  /** A refusal that names a field stands at that field, any other one under the form. */
  function refuse(err: unknown) {
    const context = err instanceof ApiError ? (err.body as { Status?: { Context?: { field?: unknown; reason?: unknown } } } | null)?.Status?.Context : undefined
    const field = typeof context?.field === "string" ? context.field : ""
    const reason = REASONS.find((one) => one === context?.reason)
    const text = field && reason ? t(`admin.brain.models.reason.${reason}`) : localizedError(err)
    if (field === "BaseURL" || field === "AccessKey" || field === "Model") setRefused({ [field]: text })
    else setError(text)
  }

  function ready() {
    setChecked(true)
    return !Object.keys(problems).length
  }

  async function check() {
    if (!ready()) return
    setChecking(true)
    setError("")
    setRefused({})
    setResult(null)
    try {
      setResult(await (role === null ? checkBrainInference(mainChange(now, draft)) : checkBrainRole(role, roleValue(now, role, draft))))
    } catch (err) { refuse(err) } finally { setChecking(false) }
  }

  async function save() {
    if (!ready()) return
    setBusy(true)
    setError("")
    setRefused({})
    try {
      const next = await (role === null ? setBrainInference(mainChange(now, draft), now.Revision) : setBrainRole(role, roleValue(now, role, draft), now.Revision))
      toast.success(t("admin.brain.models.saved", { name }))
      onDone(next)
    } catch (err) {
      setBusy(false)
      if (err instanceof ApiError && err.code === TAKEN) onStale()
      else refuse(err)
    }
  }

  return <FormDialog title={t("admin.brain.models.dialog", { name })} description={help} busy={busy} onClose={onClose} footer={<>
    <Button type="button" variant="outline" className="sm:mr-auto" busy={checking} busyLabel={t("busy.checking")} onClick={() => void check()}>{t("admin.brain.models.check")}</Button>
    {removable && <Button type="button" variant="outline" className="text-destructive" disabled={busy} onClick={onRemove}>{t("admin.brain.models.remove")}</Button>}
    <Button type="button" variant="outline" disabled={busy} onClick={onClose}>{t("confirm.cancel")}</Button>
    <Button type="submit" form="brain-model-form" busy={busy} busyLabel={t("busy.saving")}>{t("admin.brain.models.save")}</Button>
  </>}>
    <form id="brain-model-form" method="post" noValidate className="grid gap-4" onSubmit={(event) => { event.preventDefault(); void save() }}>
      <div className="grid justify-items-start gap-1">
        <span className="text-sm font-medium text-foreground">{t("admin.brain.models.protocol")}</span>
        <Segmented<BrainProtocol> label={t("admin.brain.models.protocol")} value={draft.protocol} onChange={(protocol) => patch({ protocol })}
          options={[{ value: "openai", label: "OpenAI" }, { value: "anthropic", label: "Anthropic" }]} />
      </div>
      <Field id="brain-model-address" label={t("admin.brain.models.address")} required error={shown("BaseURL")}>
        <Input id="brain-model-address" value={draft.address} autoComplete="off" spellCheck={false} placeholder="https://models.example.com" onChange={(event) => patch({ address: event.target.value })} />
      </Field>
      <Field id="brain-model-key" label={t("admin.brain.models.key")} help={role === null ? undefined : t("admin.brain.models.keyOfMain")} error={refused.AccessKey}>
        <PasswordInput id="brain-model-key" writeOnly={!draft.key} value={draft.key} autoComplete="new-password" spellCheck={false}
          placeholder={!stored ? "" : t(moved(now, role, draft) ? "admin.brain.models.keyAgain" : "admin.brain.models.keySet")} onChange={(event) => patch({ key: event.target.value })} />
      </Field>
      <Field id="brain-model-name" label={t("admin.brain.models.model")} required error={shown("Model")}>
        <Input id="brain-model-name" maxLength={200} value={draft.model} list="brain-model-offered" autoComplete="off" spellCheck={false} onChange={(event) => patch({ model: event.target.value })} />
      </Field>
      <datalist id="brain-model-offered">{(result?.Offered ?? []).map((model) => <option key={model} value={model} />)}</datalist>
      {result && <ul role="status" className="grid gap-1 text-sm">
        {result.Checks.map((one) => <li key={`${one.Role ?? ""}:${one.Model}`} className={one.Problem ? "text-destructive" : "text-[var(--ib-ok)]"}>{one.Model}: {t(`admin.brain.models.problem.${one.Problem || "none"}`)}</li>)}
      </ul>}
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    </form>
  </FormDialog>
}
