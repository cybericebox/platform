/**
 * Copies a text that has to be fetched first. Safari writes to the clipboard only inside the click, so the write starts
 * at once with a ClipboardItem that holds a promise of the text. Where that is not possible (no ClipboardItem, or a
 * browser that takes no promise in it) the text is written once it has arrived.
 */
export async function copyLoadedText(load: () => Promise<string>): Promise<void> {
  const text = load()
  if (typeof ClipboardItem !== "undefined" && navigator.clipboard.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ "text/plain": text.then((value) => new Blob([value], { type: "text/plain" })) })])
      return
    } catch {
      // the plain write below also reports a text that did not arrive
    }
  }
  await navigator.clipboard.writeText(await text)
}
