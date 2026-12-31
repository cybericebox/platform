// A start or an end of a test lab, told to every list of them in this tab and in the other tabs of the site.
const NAME = "cib-test-labs"

export function labsChanged(): void {
  if (typeof window === "undefined") return
  window.dispatchEvent(new Event(NAME))
  if (typeof BroadcastChannel === "undefined") return
  const channel = new BroadcastChannel(NAME)
  channel.postMessage(null)
  channel.close()
}

export function onLabsChanged(listener: () => void): () => void {
  window.addEventListener(NAME, listener)
  const channel = typeof BroadcastChannel === "undefined" ? null : new BroadcastChannel(NAME)
  if (channel) channel.onmessage = () => listener()
  return () => {
    window.removeEventListener(NAME, listener)
    channel?.close()
  }
}
