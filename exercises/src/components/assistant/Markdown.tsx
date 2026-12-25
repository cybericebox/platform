import { Fragment, type ReactNode } from "react"

// A small renderer for the assistant's replies: paragraphs, quotes, bullet and numbered lists, fenced code,
// and bold, italic and inline code inside a line. It builds React nodes and never injects HTML, so
// whatever the model writes is shown as text.

const INLINE = /(\*\*[^*\n]+\*\*|`[^`\n]+`|\*[^*\n]+\*)/g

function inline(text: string): ReactNode[] {
  return text.split(INLINE).filter(Boolean).map((part, index) => {
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold text-foreground">{part.slice(2, -2)}</strong>
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-muted px-1 py-0.5 font-mono text-[0.9em]">{part.slice(1, -1)}</code>
    if (part.length > 2 && part.startsWith("*") && part.endsWith("*")) return <em key={index}>{part.slice(1, -1)}</em>
    return <Fragment key={index}>{part}</Fragment>
  })
}

type Block =
  | { kind: "text"; lines: string[] }
  | { kind: "list"; ordered: boolean; items: string[] }
  | { kind: "code"; lines: string[] }
  | { kind: "quote"; lines: string[] }

const BULLET = /^\s*[-*]\s+(.*)$/
const QUOTE = /^\s*>\s?(.*)$/
const NUMBER = /^\s*\d+[.)]\s+(.*)$/

export function parseBlocks(source: string): Block[] {
  const blocks: Block[] = []
  let code: string[] | null = null
  for (const line of source.replace(/\r\n/g, "\n").split("\n")) {
    if (line.trimStart().startsWith("```")) {
      if (code) { blocks.push({ kind: "code", lines: code }); code = null } else code = []
      continue
    }
    if (code) { code.push(line); continue }
    const bullet = BULLET.exec(line)
    const number = bullet ? null : NUMBER.exec(line)
    const last = blocks[blocks.length - 1]
    const quote = QUOTE.exec(line)
    if (quote) {
      if (last?.kind === "quote") last.lines.push(quote[1])
      else blocks.push({ kind: "quote", lines: [quote[1]] })
      continue
    }
    if (bullet || number) {
      const ordered = !bullet
      const item = (bullet ?? number)![1]
      if (last?.kind === "list" && last.ordered === ordered) last.items.push(item)
      else blocks.push({ kind: "list", ordered, items: [item] })
    } else if (line.trim() === "") {
      // A blank line ends the paragraph; an empty text block marks the break and is dropped below.
      if (last?.kind !== "text" || last.lines.length > 0) blocks.push({ kind: "text", lines: [] })
    } else if (last?.kind === "text") {
      last.lines.push(line)
    } else {
      blocks.push({ kind: "text", lines: [line] })
    }
  }
  // An unclosed fence is a reply still being written: show what has arrived as code.
  if (code) blocks.push({ kind: "code", lines: code })
  return blocks.filter((block) => block.kind !== "text" || block.lines.length > 0)
}

export function Markdown({ text }: { text: string }) {
  return <div className="flex min-w-0 max-w-full flex-col gap-2 break-words text-sm leading-6 text-[var(--ib-body)]">
    {parseBlocks(text).map((block, index) => {
      if (block.kind === "code") return <pre key={index} className="overflow-x-auto rounded-md border border-border bg-muted/40 p-3 font-mono text-xs leading-5 text-foreground">{block.lines.join("\n")}</pre>
      if (block.kind === "list") {
        const List = block.ordered ? "ol" : "ul"
        return <List key={index} className={block.ordered ? "list-decimal space-y-1 pl-5" : "list-disc space-y-1 pl-5"}>
          {block.items.map((item, itemIndex) => <li key={itemIndex}>{inline(item)}</li>)}
        </List>
      }
      const Text = block.kind === "quote" ? "blockquote" : "p"
      return <Text key={index} className={block.kind === "quote" ? "rounded-md bg-muted/60 px-3 py-2" : undefined}>{block.lines.map((line, lineIndex) => <Fragment key={lineIndex}>{lineIndex > 0 && <br />}{inline(line)}</Fragment>)}</Text>
    })}
  </div>
}
