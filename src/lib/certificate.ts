// The CA certificate of a lab server, as a person gives it: a file (PEM or binary DER, one certificate or a chain) or
// pasted text. Only certificates leave this module: a private key is refused, never kept or sent.

export const CA_MAX_BYTES = 64 * 1024
export const CA_ACCEPT = ".pem,.crt,.cer,.der"

export type CaError = "noCertificate" | "privateKey" | "tooBig"
export type CaResult = { pem: string; error?: never } | { pem?: never; error: CaError }

const CERTIFICATE = /-----BEGIN CERTIFICATE-----[A-Za-z0-9+/=\s]+?-----END CERTIFICATE-----/g
const PRIVATE_KEY = /PRIVATE KEY(?: BLOCK)?-----/

export function certificateFromText(text: string): CaResult {
  if (new TextEncoder().encode(text).length > CA_MAX_BYTES) return { error: "tooBig" }
  if (PRIVATE_KEY.test(text)) return { error: "privateKey" }
  const blocks = text.match(CERTIFICATE)
  return blocks ? { pem: blocks.map((block) => block.replace(/\r/g, "")).join("\n") + "\n" } : { error: "noCertificate" }
}

// One DER value: its tag, where its content is and where the next value starts.
function derValue(bytes: Uint8Array, at: number): { tag: number; from: number; to: number } | null {
  let from = at + 2
  if (from > bytes.length) return null
  let length = bytes[at + 1]!
  if (length & 0x80) {
    const count = length & 0x7f
    if (count < 1 || count > 3 || from + count > bytes.length) return null
    length = 0
    for (let i = 0; i < count; i++) length = length * 256 + bytes[from++]!
  }
  const to = from + length
  return to > bytes.length ? null : { tag: bytes[at]!, from, to }
}

const tags = (bytes: Uint8Array, from: number, to: number): number[] => {
  const found: number[] = []
  for (let at = from; at < to;) {
    const value = derValue(bytes, at)
    if (!value) return []
    found.push(value.tag)
    at = value.to
  }
  return found
}

const SEQUENCE = 0x30, INTEGER = 0x02, BIT_STRING = 0x03, OCTET_STRING = 0x04

// Binary certificates one after another (a certificate is SEQUENCE { SEQUENCE, SEQUENCE, BIT STRING }). A binary
// private key starts with its version number, followed by the key.
function certificateFromDer(bytes: Uint8Array): CaResult {
  const blocks: string[] = []
  for (let at = 0; at < bytes.length;) {
    const value = derValue(bytes, at)
    if (!value || value.tag !== SEQUENCE) return { error: "noCertificate" }
    const [first, second, third, ...rest] = tags(bytes, value.from, value.to)
    if (first === INTEGER && (second === INTEGER || second === OCTET_STRING || third === OCTET_STRING)) return { error: "privateKey" }
    if (first !== SEQUENCE || second !== SEQUENCE || third !== BIT_STRING || rest.length > 0) return { error: "noCertificate" }
    const base64 = btoa(Array.from(bytes.subarray(at, value.to), (byte) => String.fromCharCode(byte)).join(""))
    blocks.push(`-----BEGIN CERTIFICATE-----\n${base64.match(/.{1,64}/g)!.join("\n")}\n-----END CERTIFICATE-----`)
    at = value.to
  }
  return blocks.length > 0 ? { pem: blocks.join("\n") + "\n" } : { error: "noCertificate" }
}

export async function certificateFromFile(file: File): Promise<CaResult> {
  if (file.size > CA_MAX_BYTES) return { error: "tooBig" }
  const bytes = new Uint8Array(await file.arrayBuffer())
  const text = new TextDecoder().decode(bytes)
  return text.includes("-----BEGIN ") ? certificateFromText(text) : certificateFromDer(bytes)
}
