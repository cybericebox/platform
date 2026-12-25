/**
 * issues.ts — the list “Fix before publishing”: every invalid field of the draft as one line
 * ("Variant 2, subtask 3, condition 1: Enter a port from 1 to 65535"). The list only navigates; the message itself
 * stays beside its field.
 */
import { t } from "@/i18n/t"
import { richTextHasContent } from "@/lib/hintText"
import { MIN_OPTIONS } from "@/api/exercises/model"
import { draftSchema, type DraftFormValues } from "@/lib/exerciseSchemas"
import { inheritedLists } from "@/lib/linkedVariants"

export type EditorIssue = {
  /** Form path of the invalid field. */
  path: (string | number)[]
  message: string
  /** Index of the variant the field belongs to, or null (the exercise itself). */
  variant: number | null
  /** The whole line, capitalised. */
  text: string
}

const lowerFirst = (text: string) => (text ? text.charAt(0).toLowerCase() + text.slice(1) : text)
const upperFirst = (text: string) => (text ? text.charAt(0).toUpperCase() + text.slice(1) : text)

/** "subtask 3, condition 1": where in the variant the path points. */
function placeOf(values: DraftFormValues, path: (string | number)[]): string[] {
  const variant = typeof path[1] === "number" ? values.Variants[path[1]] : undefined
  if (!variant) return []
  const parts: string[] = []
  if (path[2] === "Weight") parts.push(t("ed.shell.issue.weight"))
  if (path[2] === "Opponents") parts.push(t("ed.shell.issue.opponents"))
  if (path[2] === "Defender") parts.push(t("ed.shell.issue.defender"))
  if (path[2] === "Tasks" && typeof path[3] === "number") {
    parts.push(t("ed.shell.issue.task", { n: path[3] + 1 }))
    if (path[4] === "Check" && path[5] === "State" && path[6] === "Conditions" && typeof path[7] === "number") parts.push(t("ed.shell.issue.condition", { n: path[7] + 1 }))
    if (path[4] === "Hints" && typeof path[5] === "number") parts.push(t("ed.shell.issue.hint", { n: path[5] + 1 }))
    if (path[4] === "Placeholders" && typeof path[5] === "number") parts.push(t("ed.shell.issue.placeholder"))
    if (path[4] === "Content" && typeof path[5] === "number") parts.push(t("ed.shell.issue.block", { n: path[5] + 1 }))
  }
  if (path[2] === "Topology") {
    if (path[3] === "Devices" && typeof path[4] === "number") {
      const device = variant.Topology.Devices[path[4]]
      parts.push(t("ed.shell.issue.device", { name: device?.Name || String(path[4] + 1) }))
    } else if (path[3] === "Variables") parts.push(t("ed.shell.issue.variable"))
    else if (path[3] === "Connections") parts.push(t("ed.shell.issue.connection"))
  }
  return parts
}

/** One line for a field of the draft: where it is ("Variant 2, subtask 3") and what is wrong. */
export function describeIssue(values: DraftFormValues, path: (string | number)[], message: string): EditorIssue {
  const variant = path[0] === "Variants" && typeof path[1] === "number" ? path[1] : null
  const where = [...(variant !== null && values.Variants.length > 1 ? [t("ed.shell.issue.variant", { n: variant + 1 })] : []), ...placeOf(values, path)]
  return { path, message, variant, text: upperFirst(where.length ? `${where.join(", ")}: ${lowerFirst(message)}` : message) }
}

/** What a choice, a matching table or a list of spellings still needs before publishing. */
export function answerIssues(answer: DraftFormValues["Variants"][number]["Tasks"][number]["Check"]["Answer"]): { path: (string | number)[]; message: string }[] {
  const out: { path: (string | number)[]; message: string }[] = []
  const at = (path: (string | number)[], message: string) => out.push({ path, message })
  const unique = (items: { text: string; path: (string | number)[] }[]) => {
    const seen = new Set<string>()
    for (const item of items) {
      const text = item.text.trim().toLowerCase()
      if (!text) at(item.path, t("ed.b.val.itemRequired"))
      else if (seen.has(text)) at(item.path, t("ed.b.val.itemDuplicate"))
      seen.add(text)
    }
  }
  if (answer.Type === "one" || answer.Type === "many") {
    if (answer.Options.length < MIN_OPTIONS) at(["Options"], t("ed.b.val.optionsMin"))
    unique(answer.Options.map((option, i) => ({ text: option.Text, path: ["Options", i, "Text"] })))
    const right = answer.Options.filter((option) => option.Correct).length
    if (answer.Type === "one" && right !== 1) at(["Options"], t("ed.b.val.correctOne"))
    if (answer.Type === "many" && (right === 0 || right === answer.Options.length)) at(["Options"], t("ed.b.val.correctMany"))
  }
  if (answer.Type === "match") {
    if (answer.Pairs.length < MIN_OPTIONS) at(["Pairs"], t("ed.b.val.pairsMin"))
    unique(answer.Pairs.map((pair, i) => ({ text: pair.Left, path: ["Pairs", i, "Left"] })))
    unique([...answer.Pairs.map((pair, i) => ({ text: pair.Right, path: ["Pairs", i, "Right"] })), ...answer.Distractors.map((item, i) => ({ text: item.Text, path: ["Distractors", i, "Text"] }))])
  }
  if (answer.Type === "text" && answer.Mode === "accept" && !answer.Pattern && !answer.Accept.some((value) => value.trim())) at(["Accept"], t("ed.b.val.acceptRequired"))
  return out
}

/** Every invalid field of the draft, one line per field and message. */
export function draftIssues(values: DraftFormValues): EditorIssue[] {
  const found: { path: (string | number)[]; message: string }[] = []
  const parsed = draftSchema.safeParse(values)
  if (!parsed.success) for (const issue of parsed.error.issues) found.push({ path: issue.path.filter((part): part is string | number => typeof part !== "symbol"), message: issue.message })
  // Publish needs a description; the draft saves without one.
  values.Variants.forEach((variant, vi) => variant.Tasks.forEach((task, ti) => {
    const at = (path: (string | number)[], message: string) => found.push({ path: ["Variants", vi, "Tasks", ti, ...path], message })
    if (task.Kind === "theory") {
      if (task.Content.length === 0) at(["Content"], t("ed.b.val.contentRequired"))
      task.Content.forEach((block, bi) => {
        if (block.Type === "text" && !richTextHasContent(block.Doc)) at(["Content", bi, "Doc"], t("ed.b.val.blockText"))
        if (block.Type === "embed" && !block.Url.trim()) at(["Content", bi, "Url"], t("ed.b.val.videoLink"))
        if (block.Type !== "text" && block.Type !== "embed" && !block.FileID) at(["Content", bi, "FileID"], t("ed.b.val.blockFile"))
      })
      return
    }
    if (!task.Difficulty) at(["Difficulty"], t("ed.b.val.difficultyRequired"))
    if (!richTextHasContent(task.Description)) at(["Description"], t("admin.ex.err.taskDescriptionRequired"))
    if (task.Check.Kind !== "answer") return
    const answer = task.Check.Answer
    // What a linked variant takes from its base is checked at the base.
    const base = variant.LinkedTo ? values.Variants.find((candidate) => candidate.ID === variant.LinkedTo) : undefined
    if (inheritedLists(answer, base?.Tasks[ti]?.Check.Answer)) return
    for (const issue of answerIssues(answer)) at(["Check", "Answer", ...issue.path], issue.message)
  }))
  const seen = new Set<string>()
  const out: EditorIssue[] = []
  for (const { path, message } of found) {
    const key = `${path.join(".")}\0${message}`
    if (seen.has(key)) continue
    seen.add(key)
    out.push(describeIssue(values, path, message))
  }
  return out
}
