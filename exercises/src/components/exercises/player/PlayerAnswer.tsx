"use client"

// The answers of a step: every question has its mark, its field and its own button. A right answer stays, read only, with a green check; a
// wrong one stays in its field with a red mark and can be changed. No verdict in words and no time.
import { useId, useState, type ReactNode } from "react"
import { Check, X } from "lucide-react"

import { useT } from "@/i18n/useT"
import { checkDeployChoice, checkDeployFlag, type DeployAnswer } from "@/api/exercises/deploy"
import type { AnswerCheckDTO } from "@/api/exercises/model"
import { Button } from "@/components/ui/button"
import { Input } from "@/components/ui/input"
import { toast } from "@/components/ui/toast"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { cn } from "@/utils/cn"
import { ChoiceAnswer, NO_CHOICE, choiceInput, type Choice } from "@/components/exercises/editor/test/ChoiceAnswer"

export type Question = { id: string; label?: ReactNode; answer: AnswerCheckDTO; runAnswer?: DeployAnswer | null }
/** What the person last answered and how it was marked (null: changed since, or not checked yet). */
export type Kept = { value?: string; choice?: Choice; right: boolean | null }

export function AnswerMark({ right }: { right: boolean | null }) {
  const t = useT()
  if (right === null) return <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center"><span className="h-5 w-5 rounded-full border border-[var(--ib-control)]" /></span>
  return <span role="img" aria-label={t(right ? "academy.player.answer.right" : "academy.player.answer.wrong")} className="flex h-8 w-8 shrink-0 items-center justify-center">
    <span className={cn("flex h-6 w-6 items-center justify-center rounded-full text-white", right ? "bg-[var(--ib-ok)]" : "bg-[var(--ib-danger)]")}>
      {right ? <Check aria-hidden="true" size={15} strokeWidth={3} /> : <X aria-hidden="true" size={15} strokeWidth={3} />}
    </span>
  </span>
}

/** How a question is answered now: by choosing (the items the run lists) or by typing; and whether there is something to check. */
function answerOf(question: Question, kept: Kept | undefined) {
  const chosen = question.runAnswer && question.runAnswer.Type !== "text" ? question.runAnswer : null
  const value = kept?.value ?? ""
  const choice = kept?.choice ?? NO_CHOICE
  const input = chosen ? choiceInput(chosen, choice) : null
  return { chosen, value, choice, input, complete: chosen ? input !== null : value !== "" }
}

/**
 * One question is one row of three columns: the mark, the question with its field under it, and its own small button. On a
 * phone the button stands under the field. Once checked, the button rests until the answer is changed.
 */
function QuestionRow({ deployId, question, kept, solved, waiting, onKeep }: { deployId: string; question: Question; kept?: Kept; solved: boolean; waiting?: ReactNode; onKeep: (kept: Kept) => void }) {
  const t = useT()
  const id = useId()
  const [checking, setChecking] = useState(false)
  const { answer } = question
  const flag = answer.Type === "flag"
  const { chosen, value, choice, input, complete } = answerOf(question, kept)
  const right = solved || kept?.right === true ? true : kept?.right ?? null

  // Until the lab is there the row already stands: what waits takes the field's place, so nothing moves afterwards.
  const held = right === true ? undefined : waiting
  async function check() {
    if (held || checking || right !== null || !complete) return
    setChecking(true)
    try {
      const result = await (input ? checkDeployChoice(deployId, question.id, input) : checkDeployFlag(deployId, question.id, value))
      onKeep({ value, choice, right: result.Correct })
    } catch (cause) {
      toast.error(t("academy.player.answer.failed", { reason: exerciseErrorMessage(cause) }))
    } finally {
      setChecking(false)
    }
  }
  const field = held && !chosen
    ? <div className="flex min-h-8 items-center rounded-md border border-dashed border-border px-3 pointer-coarse:min-h-11">{held}</div>
    : chosen
    ? <fieldset disabled={right === true || Boolean(held)} className={cn("m-0 min-w-0 border-0 p-0", chosen.Type !== "match" && "[&_fieldset]:mt-0")}><ChoiceAnswer answer={chosen} value={choice} name={id} onChange={(next) => onKeep({ choice: next, right: null })} /></fieldset>
    : <Input id={id} value={value} readOnly={right === true} aria-labelledby={question.label ? id + "-q" : undefined} aria-label={question.label ? undefined : t("ed.d.answer.title")} aria-invalid={right === false || undefined}
      autoComplete="off" spellCheck={false} className={cn("w-full", flag && "font-mono")}
      placeholder={right === true ? "" : answer.InputHint || t(flag ? "ed.d.answer.placeholderFlag" : "ed.d.answer.placeholderText")}
      onChange={(event) => onKeep({ value: event.target.value, right: null })}
      onKeyDown={(event) => { if (event.key === "Enter") void check() }} />
  // A typed answer is one unit, so the mark and the button stand in its middle; a list is long, so they stand on its first
  // line: the question, else the first option's text, else the column names of a matching table (hidden on a phone).
  const first = !chosen || question.label ? "" : chosen.Type === "match" ? "max-sm:mt-[11px]" : "mt-[3px]"
  return <div className="grid grid-cols-[2rem_minmax(0,1fr)] gap-x-2 gap-y-2 sm:grid-cols-[2rem_minmax(0,1fr)_auto] sm:gap-x-3">
    <div className={cn(chosen ? cn("self-start", first) : "self-center")}><AnswerMark right={right} /></div>
    <div className="min-w-0 space-y-2">
      {question.label && <div id={id + "-q"} className="flex min-h-8 min-w-0 flex-col justify-center text-sm font-medium text-foreground [overflow-wrap:anywhere]">{question.label}</div>}
      {held && chosen ? <div className="relative">{field}<div className="absolute inset-0 flex items-center justify-center"><div className="rounded-md bg-background px-3 py-1">{held}</div></div></div> : field}
    </div>
    <div className={cn("col-start-2 justify-self-end sm:col-start-3", chosen ? cn("sm:self-start", !question.label && chosen.Type !== "match" && "sm:mt-[3px]") : "sm:self-center")}>
      <Button type="button" variant={right === null ? "default" : "outline"} busy={checking} busyLabel={t("academy.player.answer.saving")} className="player-check" disabled={Boolean(held) || right !== null || !complete} onClick={() => void check()}>
        {t(right === null ? "academy.player.answer.save" : "academy.player.answer.saved")}
      </Button>
    </div>
  </div>
}

/**
 * The questions of a step, divided by thin lines; each is checked by its own button.
 * `solved`: the run already keeps the step as solved, whatever this browser remembers.
 */
export function PlayerAnswer({ deployId, questions, kept, solved, note, waiting, bare, onKeep }: {
  deployId: string
  questions: Question[]
  kept: Readonly<Record<string, Kept>>
  solved: boolean
  note?: string
  /** What the field says while the lab is not there. */
  waiting?: ReactNode
  /** One row among other items of a step: the step draws the lines. */
  bare?: boolean
  onKeep: (questionId: string, kept: Kept) => void
}) {
  const t = useT()
  return <section aria-label={t("ed.d.answer.title")} className={cn("divide-y divide-border", !bare && "border-y border-border")}>
    {note && <p role="note" className="py-3 text-sm text-muted-foreground">{note}</p>}
    {questions.map((question) => <div key={question.id} className={bare ? undefined : "py-4"}>
      <QuestionRow deployId={deployId} question={question} kept={kept[question.id]} solved={solved} waiting={waiting} onKeep={(next) => onKeep(question.id, next)} />
    </div>)}
  </section>
}

/** A step with nothing to type (theory, a check of the lab's state) that is done. */
export function StepDone() {
  const t = useT()
  return <p role="status" className="flex items-center gap-2 text-sm font-medium text-foreground"><AnswerMark right />{t("academy.player.answer.done")}</p>
}
