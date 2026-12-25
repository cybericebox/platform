// Line breaks of the guide text. A dash never starts a line and a word of one or two letters never ends one: both stay with
// their neighbour through a non-breaking space. A short quoted name («Імпортувати архів») stays in one piece. Tags, code and blocks of code are left as they are.
const NBSP = "\u00A0"
/** A longer quotation may break: in one piece it would not fit a phone. */
const WHOLE_QUOTE = 24

function text(part: string): string {
  return part
    .replace(/«[^«»]+»|“[^“”]+”/g, (quote) => quote.length <= WHOLE_QUOTE ? quote.replaceAll(" ", NBSP) : quote)
    .replace(/ (?=[—–·])/g, NBSP)
    // Twice: in «і в ній» the second short word shares its space with the first.
    .replace(/(^|[\s«(“\u00A0])(\p{L}{1,2}) (?=\S)/gu, `$1$2${NBSP}`)
    .replace(/(^|[\s«(“\u00A0])(\p{L}{1,2}) (?=\S)/gu, `$1$2${NBSP}`)
}

/** Applies the rules to html (or plain text). */
export function guideTypography(html: string): string {
  return html
    .split(/(<pre[\s\S]*?<\/pre>|<code>[\s\S]*?<\/code>|<[^>]+>)/)
    .map((part, index) => index % 2 === 1 ? part : text(part))
    .join("")
}
