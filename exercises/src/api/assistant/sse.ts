// Reads a text/event-stream body into frames. The browser's EventSource is not used: it cannot
// report the status of a failed request, which the page needs to tell "sign in again" from
// "the service is down".

export interface SseFrame {
  id: string | null
  event: string
  data: string
}

/** Calls onFrame for every complete event. Resolves when the stream ends, rejects when it breaks. */
export async function readSse(body: ReadableStream<Uint8Array>, onFrame: (frame: SseFrame) => void): Promise<void> {
  const reader = body.getReader()
  const decoder = new TextDecoder()
  let buffer = ""
  let id: string | null = null
  let event = ""
  let data: string[] = []

  const line = (text: string) => {
    if (text === "") {
      // A blank line ends the event; one without data (a comment, a keep-alive) carries nothing.
      if (data.length > 0) onFrame({ id, event: event || "message", data: data.join("\n") })
      event = ""
      data = []
      return
    }
    if (text.startsWith(":")) return
    const colon = text.indexOf(":")
    const field = colon === -1 ? text : text.slice(0, colon)
    const value = colon === -1 ? "" : text.slice(colon + 1).replace(/^ /, "")
    if (field === "data") data.push(value)
    else if (field === "event") event = value
    else if (field === "id") id = value
  }

  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    let end = buffer.search(/\r\n|\n|\r/)
    while (end !== -1) {
      // A lone \r at the very end may be the first half of \r\n: wait for the next chunk.
      if (buffer[end] === "\r" && end === buffer.length - 1) break
      line(buffer.slice(0, end))
      buffer = buffer.slice(end + (buffer.startsWith("\r\n", end) ? 2 : 1))
      end = buffer.search(/\r\n|\n|\r/)
    }
  }
}
