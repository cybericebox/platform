// A passkey confirmation through the browser's JSON API (the same shapes the backend speaks: Options is {"publicKey": …},
// Credential is the toJSON() form). Only signing in with an existing key; keys are managed on ID.
export type PasskeyCeremony = { CeremonyID: string; Options: { publicKey: unknown } }

type Statics = { parseRequestOptionsFromJSON(json: unknown): CredentialRequestOptions["publicKey"] }

function statics(): Statics | null {
  if (typeof window === "undefined" || typeof PublicKeyCredential === "undefined") return null
  const api = PublicKeyCredential as unknown as Partial<Statics>
  return api.parseRequestOptionsFromJSON ? (api as Statics) : null
}

export const passkeysSupported = () => statics() !== null && Boolean(navigator.credentials)

/** The person closed the browser's prompt: not an error of the server. */
export const isPasskeyDismissed = (err: unknown) => err instanceof DOMException && (err.name === "NotAllowedError" || err.name === "AbortError")

export async function getPasskey(options: PasskeyCeremony["Options"]): Promise<unknown> {
  const api = statics()
  if (!api) throw new Error("passkeys are not supported")
  const credential = await navigator.credentials.get({ publicKey: api.parseRequestOptionsFromJSON(options.publicKey) })
  if (!credential) throw new DOMException("no credential", "NotAllowedError")
  return (credential as unknown as { toJSON(): unknown }).toJSON()
}
