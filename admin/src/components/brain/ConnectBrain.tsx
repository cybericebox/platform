"use client"

import { useT } from "@/i18n/useT"
import { useState } from "react"
import { ApiError } from "@/api/client"
import { connectBrain, type BrainConnection } from "@/api/brain"
import { CaField, checkCa, ENDPOINT, Field } from "@/components/agents/AgentDialogs"
import { Input } from "@/components/ui/input"
import { PasswordInput } from "@/components/ui/password-input"
import { Wizard } from "@/components/ui/wizard"
import { localizedError } from "@/i18n/apiError"

/** The field the server refused, by its name in the request; null when it names none. */
function refusedField(err: unknown): string | null {
  const field = err instanceof ApiError ? (err.body as { Status?: { Context?: { field?: unknown } } } | null)?.Status?.Context?.field : null
  return typeof field === "string" ? field : null
}

/** Connecting, and connecting again with a new one-time token. */
export function ConnectBrain({ current, onClose, onDone }: { current: BrainConnection; onClose: () => void; onDone: (next: BrainConnection) => void }) {
  const t = useT()
  const again = current.State !== "off"
  const [endpoint, setEndpoint] = useState(current.Endpoint)
  const [token, setToken] = useState("")
  const [ca, setCa] = useState("")
  const [checked, setChecked] = useState(false)
  const [refused, setRefused] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const caChecked = checkCa(ca)
  const badEndpoint = !ENDPOINT.test(endpoint.trim())
  const forget = (field: string) => setRefused((now) => ({ ...now, [field]: "" }))

  async function submit() {
    setBusy(true)
    setError("")
    setRefused({})
    try {
      onDone(await connectBrain({ Endpoint: endpoint.trim(), EnrollmentToken: token.trim(), CAPEM: caChecked.pem ?? "" }))
    } catch (err) {
      setBusy(false)
      const field = refusedField(err)
      if (!field) { setError(localizedError(err)); return }
      setRefused({ [field]: localizedError(err) })
    }
  }

  return <Wizard title={t(again ? "admin.brain.reconnect" : "admin.brain.connect.title")} submitLabel={t(again ? "admin.brain.reconnect.submit" : "admin.brain.connect")} busy={busy} busyLabel={t("busy.connecting")}
    error={error} dirty={endpoint !== current.Endpoint || !!token || !!ca} onSubmit={submit} onClose={onClose} steps={[
      { key: "connect", title: t("admin.brain.connection"), check: () => { setChecked(true); return !badEndpoint && !!token.trim() && !caChecked.error }, content: <div className="grid gap-4">
        <Field id="brain-endpoint" label={t("admin.brain.endpoint")} help={t("admin.brain.endpointHelp")} required error={(checked && badEndpoint ? t("admin.agents.error.endpoint") : "") || refused.Endpoint}>
          <Input id="brain-endpoint" value={endpoint} autoComplete="off" spellCheck={false} placeholder="brain.example.com:443" onChange={(event) => { forget("Endpoint"); setEndpoint(event.target.value) }} />
        </Field>
        <Field id="brain-token" label={t("admin.brain.token")} help={t("admin.brain.tokenHelp")} required error={(checked && !token.trim() ? t("admin.brain.tokenMissing") : "") || refused.EnrollmentToken}>
          <PasswordInput id="brain-token" value={token} autoComplete="off" spellCheck={false} onChange={(event) => { forget("EnrollmentToken"); setToken(event.target.value) }} />
        </Field>
        <CaField id="brain-ca" value={ca} onChange={setCa} hint={t("admin.brain.caHelp")} error={checked ? caChecked.error : undefined} />
        {refused.CAPEM && <p role="alert" className="text-sm text-destructive">{refused.CAPEM}</p>}
      </div> },
    ]} />
}
