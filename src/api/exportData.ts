// GET answers with the file itself (application/json, Content-Disposition: attachment), not the usual envelope.
// A session that was neither opened nor confirmed lately is refused (403, code 60429).
import { ApiError, apiUrl } from "@/api/client"
import { redirectToSignIn } from "@/lib/auth"

const EXPORT_PATH = "/api/auth/account/export"
const EXPORT_FALLBACK_FILE = "cyber-ice-box-my-data.json"

function fileNameOf(res: Response): string {
  const match = /filename="?([^";]+)"?/i.exec(res.headers.get("Content-Disposition") ?? "")
  return match?.[1] ?? EXPORT_FALLBACK_FILE
}

function parseRetryAfter(value: string | null): number | undefined {
  const seconds = value ? Number(value) : NaN
  return Number.isFinite(seconds) && seconds > 0 ? seconds : undefined
}

export async function downloadMyData(): Promise<void> {
  const res = await fetch(apiUrl(EXPORT_PATH), { credentials: "include" })
  if (!res.ok) {
    let body: unknown
    try { body = await res.json() } catch { body = undefined }
    const status = (body as { Status?: { Code?: number; Message?: string } } | undefined)?.Status
    const err = new ApiError(res.status, body, status?.Message, res.headers.get("X-Sign-In-URL") ?? undefined, status?.Code, parseRetryAfter(res.headers.get("Retry-After")))
    if (res.status === 401) {
      redirectToSignIn(err.signInUrl, window.location.href)
      return new Promise<never>(() => {})
    }
    throw err
  }
  const url = URL.createObjectURL(await res.blob())
  const link = document.createElement("a")
  link.href = url
  link.download = fileNameOf(res)
  document.body.appendChild(link)
  link.click()
  link.remove()
  URL.revokeObjectURL(url)
}
