import type {ReactNode} from "react"
import "./tip-copy.css"

// The text of a tooltip and of every «?»: each line stands on its own, and the option a line explains is marked.
// A line names its option first, in quotes or after a bullet: «Усі»: …  or  • Завжди — …
const NAMED = /^(«[^»]+»|“[^”]+”)(\s*[:—]\s*)(.+)$/
const BULLET = /^([^—:]{1,40}?)(\s+—\s+)(.+)$/

export function tipCopy(text: string): ReactNode {
  const lines = text.replaceAll("\\n", "\n").split("\n").filter(Boolean)
  if (lines.length < 2 && !NAMED.test(lines[0] ?? "")) return text
  return <span className="ib-tip__copy">{lines.map((line, index) => {
    const point = line.startsWith("• ")
    const body = point ? line.slice(2) : line
    const named = body.match(NAMED) ?? (point ? body.match(BULLET) : null)
    return <span className={point ? "ib-tip__point" : "ib-tip__paragraph"} key={index}>{named ? <><b>{named[1]}</b>{named[2]}{named[3]}</> : body}</span>
  })}</span>
}
