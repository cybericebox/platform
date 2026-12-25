// The assistant service as the page reaches it: through the platform API, which checks the
// session and passes the calls on. The stream is one long GET per session.
import { ApiError, apiDelete, apiGet, apiGetBlob, apiPost, apiPostMultipart, redirectRequiredAuth } from "@/api/client"
import { apiOrigin } from "@/lib/origins"
import { readSse } from "./sse"
import type { AssistantSource, Idea, SessionSeed } from "./types"
import { fromWire } from "./wire"

// The platform passes the bodies on as they are, so they carry the field names of the service.
const ROOT = "/api/assistant"
const session = (id: string, tail = "") => `${ROOT}/sessions/${encodeURIComponent(id)}${tail}`

export function createHttpSource(): AssistantSource {
  return {
    async ideas() {
      const data = await apiGet<Idea[] | null>(`${ROOT}/ideas`)
      return (data ?? []).map(({ id, title, text, kind }) => ({ id, title, text, kind }))
    },
    async open(seed?: SessionSeed) {
      const data = await apiPost<{ id: string }>(`${ROOT}/sessions`, seed ? { exercise_id: seed.exerciseId, version: seed.versionId ?? "" } : {})
      return data.id
    },
    async send(id, text) {
      await apiPost(session(id, "/messages"), { text })
    },
    async attach(id, file) {
      const form = new FormData()
      form.append("file", file, file.name)
      await apiPostMultipart(session(id, "/attachments"), form)
    },
    async detach(id, attachmentId) {
      await apiDelete(session(id, `/attachments/${encodeURIComponent(attachmentId)}`))
    },
    async start(id) {
      await apiPost(session(id, "/start"), {})
    },
    async stop(id) {
      await apiPost(session(id, "/stop"), {})
    },
    async save(id) {
      await apiPost(session(id, "/save"), {})
    },
    async saveRunning(id) {
      const data = await apiGet<{ State: string }>(session(id, "/save"))
      return data.State === "pending"
    },
    async download(id) {
      const file = await apiGetBlob(session(id, "/archive"))
      return { blob: file.blob, filename: file.filename ?? "task.zip" }
    },
    async close(id) {
      await apiDelete(session(id))
    },
    subscribe(id, afterSeq, onEvent, onDrop) {
      const abort = new AbortController()
      // The position goes in the query, not in a Last-Event-ID header: a custom header would add a
      // preflight to a cross-origin request that is repeated on every reconnect.
      const url = `${apiOrigin}${session(id, "/events")}?after=${afterSeq}`
      void (async () => {
        try {
          const response = await fetch(url, { credentials: "include", headers: { Accept: "text/event-stream" }, signal: abort.signal })
          if (response.status === 401) {
            redirectRequiredAuth(response.headers.get("X-Sign-In-URL"))
            return
          }
          if (!response.ok || !response.body) {
            throw new ApiError(response.status, null, undefined, undefined, undefined, undefined, response.headers.get("X-Request-ID") ?? undefined)
          }
          await readSse(response.body, (frame) => {
            const event = fromWire(frame)
            if (event) onEvent(event)
          })
          // The server closed a stream that should stay open: read it again from where it stopped.
          throw new Error("event stream ended")
        } catch (cause) {
          if (!abort.signal.aborted) onDrop(cause)
        }
      })()
      return () => abort.abort()
    },
  }
}
