// A field whose content a person has in a file: the file is read in the browser and its text fills the field.

export type TextFileResult = { text: string; error?: never } | { text?: never; error: "binary" | "tooBig" }

// The control characters a text file has: tab, the line ends and form feed. Any other means a binary file.
const TEXT_CONTROLS = new Set([9, 10, 12, 13])
const binary = (text: string) => Array.from(text).some((char) => char.charCodeAt(0) < 32 && !TEXT_CONTROLS.has(char.charCodeAt(0)))

export async function readTextFile(file: File, maxBytes: number): Promise<TextFileResult> {
  if (file.size > maxBytes) return { error: "tooBig" }
  let text: string
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(await file.arrayBuffer())
  } catch {
    return { error: "binary" }
  }
  return binary(text) ? { error: "binary" } : { text: text.replace(/\r\n?/g, "\n") }
}

/**
 * The first column of a CSV, a value per line. The separator is a comma or a semicolon (spreadsheets of some languages
 * write the latter); a quoted value keeps them, and a doubled quote in it is one quote.
 */
export function firstColumn(csv: string): string {
  const values: string[] = []
  let value = "", quoted = false, first = true
  const end = () => {
    if (value.trim()) values.push(value.trim())
    value = ""
    first = true
  }
  for (let i = 0; i < csv.length; i++) {
    const char = csv[i]
    if (quoted) {
      if (char === '"' && csv[i + 1] === '"') { i++; if (first) value += '"' }
      else if (char === '"') quoted = false
      else if (first) value += char === "\n" ? " " : char
    } else if (char === "\n") end()
    else if (char === '"') quoted = true
    else if (char === "," || char === ";") first = false
    else if (first) value += char
  }
  end()
  return values.join("\n")
}
