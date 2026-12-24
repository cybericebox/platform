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

/** Connecting, and connecting again with a new one-time token: the address first, then the enrollment. */
export function ConnectBrain({ current, onClose, onDone }: { current: BrainConnection; onClose: () => void; onDone: (next: BrainConnection) => void }) {
  const t = useT()
  const again = current.State !== "off"
  const [endpoint, setEndpoint] = useState(current.Endpoint)
  const [grpc, setGrpc] = useState(current.GRPCEndpoint)
  const [token, setToken] = useState("")
  const [ca, setCa] = useState("")
  const [checked, setChecked] = useState<"address" | "access" | null>(null)
  const [refused, setRefused] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")

  const caChecked = checkCa(ca)
  const badEndpoint = !ENDPOINT.test(endpoint.trim())
  const badGrpc = grpc.trim() !== "" && !ENDPOINT.test(grpc.trim())
  const address = checked === "address", access = checked === "access"
  const forget = (field: string) => setRefused((now) => ({ ...now, [field]: "" }))

  async function submit() {
    setBusy(true)
    setError("")
    setRefused({})
    try {
      onDone(await connectBrain({ Endpoint: endpoint.trim(), GRPCEndpoint: grpc.trim(), EnrollmentToken: token.trim(), CAPEM: caChecked.pem ?? "" }))
    } catch (err) {
      setBusy(false)
      const field = refusedField(err)
      if (!field) { setError(localizedError(err)); return }
      setRefused({ [field]: localizedError(err) })
      return field === "Endpoint" || field === "GRPCEndpoint" ? "address" : "access"
    }
  }

  return <Wizard title={t(again ? "admin.brain.reconnect" : "admin.brain.connect.title")} submitLabel={t(again ? "admin.brain.reconnect.submit" : "admin.brain.connect")} busy={busy} busyLabel={t("busy.connecting")}
    error={error} onSubmit={submit} onClose={onClose} steps={[
      { key: "address", title: t("admin.brain.step.address"), check: () => { const ok = !badEndpoint && !badGrpc; setChecked(ok ? null : "address"); return ok }, content: <div className="grid gap-4">
        <Field id="brain-endpoint" label={t("admin.brain.endpoint")} help={t("admin.brain.endpointHelp")} required error={(address && badEndpoint ? t("admin.agents.error.endpoint") : "") || refused.Endpoint}>
          <Input id="brain-endpoint" value={endpoint} autoComplete="off" spellCheck={false} placeholder="brain.example.com:443" onChange={(event) => { forget("Endpoint"); setEndpoint(event.target.value) }} />
        </Field>
        <Field id="brain-grpc" label={t("admin.brain.grpc")} help={t("admin.brain.grpcHelp")} error={(address && badGrpc ? t("admin.agents.error.endpoint") : "") || refused.GRPCEndpoint}>
          <Input id="brain-grpc" value={grpc} autoComplete="off" spellCheck={false} placeholder="brain.example.com:8443" onChange={(event) => { forget("GRPCEndpoint"); setGrpc(event.target.value) }} />
        </Field>
      </div> },
      { key: "access", title: t("admin.brain.step.access"), check: () => { setChecked("access"); return !!token.trim() && !caChecked.error }, content: <div className="grid gap-4">
        <Field id="brain-token" label={t("admin.brain.token")} help={t("admin.brain.tokenHelp")} required error={(access && !token.trim() ? t("admin.brain.tokenMissing") : "") || refused.EnrollmentToken}>
          <PasswordInput id="brain-token" value={token} autoComplete="off" spellCheck={false} onChange={(event) => { forget("EnrollmentToken"); setToken(event.target.value) }} />
        </Field>
        <CaField id="brain-ca" value={ca} onChange={setCa} hint={t("admin.brain.caHelp")} error={access ? caChecked.error : undefined} />
        {refused.CAPEM && <p role="alert" className="text-sm text-destructive">{refused.CAPEM}</p>}
      </div> },
    ]} />
}
