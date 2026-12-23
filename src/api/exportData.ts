// GET answers with the file itself (application/json, Content-Disposition: attachment), not the usual envelope.
// A session without a fresh confirmation is refused (401, STEP_UP_REQUIRED): the caller asks for it.
import { ApiError, apiUrl, STEP_UP_REQUIRED } from "@/api/client"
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

/** The received file; its address lives until the holder revokes it, so it can be saved again without the server. */
export type ExportFile = { url: string; name: string }

export async function downloadMyData(): Promise<ExportFile> {
  const res = await fetch(apiUrl(EXPORT_PATH), { credentials: "include" })
  if (!res.ok) {
    let body: unknown
    try { body = await res.json() } catch { body = undefined }
    const status = (body as { Status?: { Code?: number; Message?: string } } | undefined)?.Status
    const err = new ApiError(res.status, body, status?.Message, res.headers.get("X-Sign-In-URL") ?? undefined, status?.Code, parseRetryAfter(res.headers.get("Retry-After")))
    if (res.status === 401 && err.code !== STEP_UP_REQUIRED) {
      redirectToSignIn(err.signInUrl, window.location.href)
      return new Promise<never>(() => {})
    }
    throw err
  }
  const file = { url: URL.createObjectURL(await res.blob()), name: fileNameOf(res) }
  const link = document.createElement("a")
  link.href = file.url
  link.download = file.name
  document.body.appendChild(link)
  link.click()
  link.remove()
  return file
}
