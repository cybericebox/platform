"use client"

import { useT } from "@/i18n/useT"
import { useId, useRef, useState } from "react"

import { checkDeployChoice, checkDeployFlag, type DeployAnswer } from "@/api/exercises/deploy"
import type { AnswerCheckDTO } from "@/api/exercises/model"
import { Button } from "@/components/ui/button"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { clockTime } from "@/lib/testLab"
import { ChoiceAnswer, NO_CHOICE, choiceInput, type Choice } from "./ChoiceAnswer"

type CheckState = { kind: "idle" } | { kind: "correct"; at: number } | { kind: "wrong"; at: number } | { kind: "error" }

/**
 * The answer of a task as a participant gives it. The author types what they found, or chooses and matches among the items
 * the run lists, and the server says whether it is right; what is right never comes back.
 */
export function AnswerCheck({ deployId, taskId, taskName, answer, runAnswer, solvedAt, randomFlag, onResult }: {
  deployId: string
  taskId: string
  taskName: string
  answer: AnswerCheckDTO
  /** What the run lists for a task that is chosen, not typed; absent for a flag. */
  runAnswer?: DeployAnswer | null
  /** The task is already solved (kept with the deploy): the moment, or true when the moment is unknown; null when open. */
  solvedAt: number | null | true
  /** A static test whose task has no fixed value: the flag is random, so it cannot be solved. */
  randomFlag: boolean
  onResult: (correct: boolean) => void
}) {
  const t = useT()
  const errorId = useId()
  const inputId = useId()
  const [value, setValue] = useState("")
  const [choice, setChoice] = useState<Choice>(NO_CHOICE)
  const [state, setState] = useState<CheckState>({ kind: "idle" })
  const [checking, setChecking] = useState(false)
  const pending = useRef(false)
  const revision = useRef(0)
  const flag = answer.Type === "flag"
  const chosen = runAnswer && runAnswer.Type !== "text" ? runAnswer : null
  const input = chosen ? choiceInput(chosen, choice) : null
  const complete = chosen ? input !== null : value !== ""
  const solved = solvedAt !== null || state.kind === "correct"
  const at = state.kind === "correct" ? state.at : typeof solvedAt === "number" ? solvedAt : null

  function check() {
    if (!complete || pending.current) return
    pending.current = true
    setChecking(true)
    const mine = revision.current
    ;(input ? checkDeployChoice(deployId, taskId, input) : checkDeployFlag(deployId, taskId, value)).then(
      (result) => {
        if (revision.current === mine) setState(result.Correct ? { kind: "correct", at: Date.now() } : { kind: "wrong", at: Date.now() })
        onResult(result.Correct)
      },
      () => { if (revision.current === mine) setState({ kind: "error" }) },
    ).finally(() => { pending.current = false; setChecking(false) })
  }

  const help = chosen
    ? { intro: t(chosen.Type === "one" ? "ed.d.answer.chooseOne" : chosen.Type === "many" ? "ed.d.answer.chooseMany" : "ed.d.answer.helpMatch") }
    : {
      intro: t(flag ? "ed.d.answer.helpFlag" : "ed.d.answer.helpText"),
      ...(flag ? {} : { default: t(answer.IgnoreCase ? "ed.d.answer.helpIgnoreCase" : "ed.d.answer.helpCase") }),
    }
  // The line is always laid out, so a result never moves the block.
  const result = <p id={errorId} role={state.kind === "idle" ? undefined : "alert"} className="mt-1 min-h-4 text-xs text-destructive">
    {state.kind === "wrong" && <>{t(flag ? "ed.d.answer.wrongFlag" : "ed.d.answer.wrongText")} · <span className="tabular-nums">{clockTime(state.at)}</span></>}
    {state.kind === "error" && t("ed.d.answer.failed")}
  </p>
  const described = state.kind === "wrong" || state.kind === "error" ? errorId : undefined
  const button = <Button type="button" busy={checking} busyLabel={t("ed.d.answer.checking")} disabled={!complete}
    aria-label={t("ed.d.answer.checkNamed", { name: taskName })} onClick={check}>{t("ed.d.answer.check")}</Button>
  return <section className="rounded-lg border border-border p-4" aria-label={t("ed.d.answer.title")}>
    <FieldLabel text={t("ed.d.answer.title")} htmlFor={chosen ? undefined : inputId} help={help} />
    {randomFlag && <p role="note" className="mt-1 text-sm text-muted-foreground">{t("ed.d.answer.random")}</p>}
    {solved
      ? <p role="status" className="mt-2 flex items-center gap-2 text-sm text-[var(--ib-ok)]">
        {t(flag ? "ed.d.answer.foundFlag" : "ed.d.answer.foundText")}{at !== null && <> · <span className="tabular-nums">{clockTime(at)}</span></>}
      </p>
      : chosen
        ? <>
          <ChoiceAnswer answer={chosen} value={choice} name={inputId} describedBy={described}
            onChange={(next) => { revision.current++; setChoice(next); setState({ kind: "idle" }) }} />
          {result}
          <div className="mt-1 flex justify-end">{button}</div>
        </>
        : <div className="mt-2 flex flex-wrap items-start gap-2">
          <div className="min-w-[min(100%,14rem)] flex-1">
            <Input id={inputId} value={value} autoComplete="off" spellCheck={false} className={flag ? "font-mono" : undefined}
              aria-invalid={state.kind === "wrong"} aria-describedby={described}
              placeholder={answer.InputHint || t(flag ? "ed.d.answer.placeholderFlag" : "ed.d.answer.placeholderText")}
              onChange={(event) => { revision.current++; setValue(event.target.value); setState({ kind: "idle" }) }}
              onKeyDown={(event) => { if (event.key === "Enter") check() }} />
            {result}
          </div>
          {button}
        </div>}
  </section>
}
