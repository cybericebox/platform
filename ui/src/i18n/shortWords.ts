// A short word never ends a line: the space after a one- or two-letter preposition, conjunction or particle, the space
// before «б», «би», «ж», «же», and the space between a number and its unit are no-break ones. Every site's t() runs the
// text of a message through glue() before the values go in, so what people typed is never changed.
// No lookbehind: it is missing in older Safari.

const WORDS = /а|в|з|і|й|о|у|бо|до|за|зі|із|на|не|ні|по|та|то|чи|що|як|a|an|as|at|by|if|in|of|on|or|so|to/.source
const UNITS = [
  /%|мс|с|сек|хв|год|дн|секунд[аиу]?|хвилин[аиу]?|годин[аиу]?|день|дні|днів|дня|тижд(?:ень|ні|нів|ня)|тижн(?:і|ів|я)|місяц(?:ь|і|ів|я)/.source,
  /Б|[КМГТ]і?Б|бал(?:и|ів|а)?/.source,
  /ms|s|sec|min|h|hrs?|d|seconds?|minutes?|hours?|days?|weeks?|months?|points?|B|[KMGT]i?B|px/.source,
].join("|")
// What may stand before the word: the start, a space, an opening bracket or quote. A hyphen joins it to another word.
const word = (space: string) => new RegExp(`(^|[\\s(\\[«„“"])(${WORDS})${space}(?=[^\\s—–·/|])`, "giu")
const ENCLITIC = /(би?|же?)(?![\p{L}\p{N}'’ʼ-])/u.source
const enclitic = (space: string) => new RegExp(`(\\p{L})${space}${ENCLITIC}`, "gu")
// The number may be a placeholder: «{size} ГіБ».
const unit = (space: string) => new RegExp(`([\\d}])${space}(${UNITS})(?![\\p{L}\\p{N}'’ʼ-])`, "gu")
// Code inside a message is shown as it is typed.
const CODE = /(`[^`]*`|<(code|pre)\b[^>]*>[\s\S]*?<\/\2>)/gi

const NBSP = "\u00A0"

function change(text: string, from: string, to: string): string {
  const [words, enclitics, units] = [word(from), enclitic(from), unit(from)]
  const pass = (part: string) => part.replace(words, `$1$2${to}`)
  // Twice: of two short words in a row the first takes the space the second one needs before it.
  return pass(pass(text)).replace(enclitics, `$1${to}$2`).replace(units, `$1${to}$2`)
}

const outsideCode = (text: string, fix: (part: string) => string): string => {
  if (!/[`<]/.test(text)) return fix(text)
  let end = 0, result = ""
  for (const found of text.matchAll(CODE)) {
    result += fix(text.slice(end, found.index)) + found[0]
    end = found.index + found[0].length
  }
  return result + fix(text.slice(end))
}

// t() runs on every render; the messages are a fixed set.
const glued = new Map<string, string>()

/** A message with its short words and units kept beside what they belong to. */
export function glue(message: string): string {
  let result = glued.get(message)
  if (result === undefined) {
    result = message.includes(" ") ? outsideCode(message, (part) => change(part, " ", NBSP)) : message
    glued.set(message, result)
  }
  return result
}

/** The same text with plain spaces: for a search by what a person types, a file, and a text that is saved as data. */
export function unglue(text: string): string {
  return text.includes(NBSP) ? change(text, NBSP, " ") : text
}
