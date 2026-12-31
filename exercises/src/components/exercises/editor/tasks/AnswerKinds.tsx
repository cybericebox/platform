"use client"

import { useT } from "@/i18n/useT"
import { useId, useState } from "react"
import { ArrowRight, Check } from "lucide-react"
import { useFormContext, useWatch } from "react-hook-form"
import { Button } from "@/components/ui/button"
import { Checkbox } from "@/components/ui/checkbox"
import { Input } from "@/components/ui/input"
import { checkAnswer } from "@/api/exercises/answerCheck"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { FieldLabel } from "@/components/ui/field-label"
import { ConfirmDialog } from "@/components/ui/confirm-dialog"
import { RemoveAction } from "@/components/exercises/RemoveAction"
import { SectionAddButton } from "@/components/exercises/SectionAddButton"
import { MAX_ACCEPT, MAX_ITEM_TEXT, MAX_OPTIONS, MAX_OPTION_TEXT, MAX_PATTERN, MAX_RIGHT_ITEMS, MIN_OPTIONS, MAX_ANSWER_VALUE_LEN } from "@/api/exercises/model"
import { itemId, type AnswerFormValues } from "@/lib/editor/schemas/task"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { inheritedLists } from "@/lib/linkedVariants"
import { useEditor } from "../context"
import { FieldError, fieldProps, useFieldError } from "../fieldErrors"
import { TextControl } from "./fields"

type Props = { variantIndex: number; taskIndex: number }

/**
 * The answer of a task in this variant, with the writes into its form fields. A linked variant that lists nothing of its
 * own takes the base's spellings, pattern, options or pairs: then the base's answer is what is shown, read only, until
 * the variant is given lists of its own.
 */
function useAnswer({ variantIndex, taskIndex }: Props) {
  const form = useFormContext<DraftFormValues>()
  const { disabled, baseIndex } = useEditor()
  const own = `Variants.${variantIndex}.Tasks.${taskIndex}.Check.Answer` as const
  const fromBase = `Variants.${Math.max(baseIndex, 0)}.Tasks.${taskIndex}.Check.Answer` as const
  const ownAnswer = useWatch({ control: form.control, name: own })
  const baseAnswer = useWatch({ control: form.control, name: fromBase })
  // A spelling row being typed (even an empty one) is already the variant's own.
  const inherited = baseIndex >= 0 && !ownAnswer.Accept.length && inheritedLists(ownAnswer, baseAnswer) !== null
  const set = <K extends keyof AnswerFormValues>(key: K, value: AnswerFormValues[K]) => form.setValue(`${own}.${key}` as never, value as never, { shouldDirty: true })
  // The variant has lists of its own and the base has lists to go back to.
  const canReturn = baseIndex >= 0 && !inherited && !disabled && inheritedLists<AnswerFormValues>({ Type: ownAnswer.Type, Values: ownAnswer.Values } as AnswerFormValues, baseAnswer) !== null
  const takeBase = () => { set("Options", []); set("Pairs", []); set("Distractors", []); set("Accept", []); set("Pattern", "") }
  return { path: inherited ? fromBase : own, answer: inherited ? baseAnswer : ownAnswer, disabled: disabled || inherited, inherited, canReturn, takeBase, baseNumber: baseIndex + 1, readOnly: disabled, set }
}

/** Drops the variant's own lists, so it takes the base's again; asks first when something is written in them. */
function BackToBase({ base, filled, onReturn }: { base: number; filled: boolean; onReturn: () => void }) {
  const t = useT()
  const [ask, setAsk] = useState(false)
  return <>
    <Button type="button" variant="outline" onClick={() => (filled ? setAsk(true) : onReturn())}>{t("ed.b.answer.inherited", { n: base })}</Button>
    <ConfirmDialog open={ask} tone="danger" title={t("ed.b.answer.back.title", { n: base })} description={t("ed.b.answer.back.description", { n: base })}
      cancelLabel={t("confirm.cancel")} confirmLabel={t("ed.b.answer.back.confirm")} onCancel={() => setAsk(false)} onConfirm={() => { setAsk(false); onReturn() }} />
  </>
}

/** Says whose lists these are, with the way to give the variant its own (a copy of the base's to start from). */
function Inherited({ base, readOnly, onSetOwn }: { base: number; readOnly: boolean; onSetOwn: () => void }) {
  const t = useT()
  return <div className="flex flex-wrap items-center gap-2 text-[13px] text-muted-foreground">
    <span>{t("ed.b.answer.inherited", { n: base })}</span>
    {!readOnly && <Button type="button" variant="outline" onClick={onSetOwn}>{t("ed.b.answer.setOwn")}</Button>}
  </div>
}

/** “One” and “several”: a row per option, the right ones marked in the left column (a dot for one, a box for several). */
export function ChoiceOptions(props: Props) {
  const t = useT()
  const { reading } = useEditor()
  const { path, answer, disabled, inherited, canReturn, takeBase, baseNumber, readOnly, set } = useAnswer(props)
  const listError = useFieldError(`${path}.Options`)
  const options = answer.Options
  const one = answer.Type === "one"
  const mark = (index: number, on: boolean) => set("Options", options.map((option, i) => (i === index ? { ...option, Correct: on } : one && on ? { ...option, Correct: false } : option)))
  return <div className="min-w-0 space-y-2">
    <FieldLabel as="span" id={`${path}-options`} text={t("ed.b.options.title")} help={{ intro: t(one ? "ed.b.options.helpOne" : "ed.b.options.helpMany"), default: t("ed.b.options.default") }} />
    {!reading && <p aria-hidden="true" className="text-xs text-muted-foreground">{t("ed.b.options.markColumn")}</p>}
    <div role="group" aria-labelledby={`${path}-options`} {...fieldProps(`${path}.Options`, listError)} tabIndex={-1} className="space-y-1.5 focus-visible:outline-none">
        {options.map((option, index) => <div key={option.ID} className="group flex items-start gap-2">
          {reading
            // Reading: the right option carries a mark, the others none.
            ? <span className="mt-2 flex w-4 shrink-0 justify-center">{option.Correct && <><Check aria-hidden="true" className="h-4 w-4 text-foreground" /><span className="sr-only">{t("ed.b.options.right", { n: index + 1 })}</span></>}</span>
            : one
            ? <input type="radio" className="mt-2.5 h-4 w-4 shrink-0 accent-primary" name={`${path}-right`} checked={option.Correct} disabled={disabled} aria-label={t("ed.b.options.right", { n: index + 1 })} onChange={() => mark(index, true)} />
            : <Checkbox className="mt-2.5" checked={option.Correct} disabled={disabled} aria-label={t("ed.b.options.right", { n: index + 1 })} onChange={(event) => mark(index, event.target.checked)} />}
          <div className="min-w-0 flex-1 space-y-1">
            <TextControl path={`${path}.Options.${index}.Text`} ariaLabel={t("ed.b.options.text", { n: index + 1 })} disabled={disabled} maxLength={MAX_OPTION_TEXT} />
            <FieldError path={`${path}.Options.${index}.Text`} />
          </div>
          {!disabled && <RemoveAction ariaLabel={t("ed.b.options.remove", { n: index + 1 })} onClick={() => set("Options", options.filter((_, i) => i !== index))} />}
        </div>)}
    </div>
    <FieldError path={`${path}.Options`} />
    {!disabled && <div className="flex flex-wrap items-center gap-2 subtask-add-left">
      <SectionAddButton label={t("ed.b.options.add")} onClick={() => set("Options", [...options, { ID: itemId(), Text: "", Correct: false }])} blockedReason={options.length >= MAX_OPTIONS ? t("ed.b.val.optionsMax", { max: MAX_OPTIONS }) : null} />
    </div>}
    {canReturn && <BackToBase base={baseNumber} filled={options.some((option) => option.Text.trim())} onReturn={takeBase} />}
    {inherited && <Inherited base={baseNumber} readOnly={readOnly} onSetOwn={() => set("Options", options.map((option) => ({ ...option, ID: itemId() })))} />}
  </div>
}

/** “Matching”: pairs side by side (one under the other on a phone) and extra items of the right column. */
export function MatchPairs(props: Props) {
  const t = useT()
  const { path, answer, disabled, inherited, canReturn, takeBase, baseNumber, readOnly, set } = useAnswer(props)
  const listError = useFieldError(`${path}.Pairs`)
  const { Pairs: pairs, Distractors: extra } = answer
  const right = pairs.length + extra.length
  return <div className="min-w-0 space-y-2">
    <FieldLabel as="span" id={`${path}-pairs`} text={t("ed.b.pairs.title")} help={{ intro: t("ed.b.pairs.help"), default: t("ed.b.pairs.default", { min: MIN_OPTIONS }) }} />
    <div role="group" aria-labelledby={`${path}-pairs`} {...fieldProps(`${path}.Pairs`, listError)} tabIndex={-1} className="space-y-1.5 focus-visible:outline-none">
        {pairs.length > 0 && <div aria-hidden="true" className="grid gap-2 pr-10 text-xs text-muted-foreground max-sm:hidden sm:grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)]">
          <span>{t("ed.b.pairs.columnLeft")}</span><span /><span>{t("ed.b.pairs.columnRight")}</span>
        </div>}
        {pairs.map((pair, index) => <div key={pair.LeftID} className="group flex items-start gap-2">
          <div className="grid min-w-0 flex-1 items-start gap-2 rounded-md max-sm:border max-sm:border-border max-sm:p-2 sm:grid-cols-[minmax(0,1fr)_1rem_minmax(0,1fr)]">
            <div className="min-w-0 space-y-1"><TextControl path={`${path}.Pairs.${index}.Left`} ariaLabel={t("ed.b.pairs.left", { n: index + 1 })} disabled={disabled} maxLength={MAX_ITEM_TEXT} /><FieldError path={`${path}.Pairs.${index}.Left`} /></div>
            <ArrowRight aria-hidden="true" className="mt-2.5 h-4 w-4 text-muted-foreground max-sm:hidden" />
            <div className="min-w-0 space-y-1"><TextControl path={`${path}.Pairs.${index}.Right`} ariaLabel={t("ed.b.pairs.right", { n: index + 1 })} disabled={disabled} maxLength={MAX_ITEM_TEXT} /><FieldError path={`${path}.Pairs.${index}.Right`} /></div>
          </div>
          {!disabled && <RemoveAction ariaLabel={t("ed.b.pairs.remove", { n: index + 1 })} onClick={() => set("Pairs", pairs.filter((_, i) => i !== index))} />}
        </div>)}
        {extra.length > 0 && <FieldLabel as="span" text={t("ed.b.pairs.extra")} />}
        {extra.map((item, index) => <div key={item.ID} className="group flex items-start gap-2">
          <div className="min-w-0 flex-1 space-y-1 sm:ml-[calc(50%+0.75rem)]"><TextControl path={`${path}.Distractors.${index}.Text`} ariaLabel={t("ed.b.pairs.extraN", { n: index + 1 })} disabled={disabled} maxLength={MAX_ITEM_TEXT} /><FieldError path={`${path}.Distractors.${index}.Text`} /></div>
          {!disabled && <RemoveAction ariaLabel={t("ed.b.pairs.removeExtra", { n: index + 1 })} onClick={() => set("Distractors", extra.filter((_, i) => i !== index))} />}
        </div>)}
    </div>
    <FieldError path={`${path}.Pairs`} />
    <FieldError path={`${path}.Distractors`} />
    {!disabled && <div className="flex flex-wrap items-center gap-2 subtask-add-left">
      <SectionAddButton label={t("ed.b.pairs.add")} onClick={() => set("Pairs", [...pairs, { LeftID: itemId(), Left: "", RightID: itemId(), Right: "" }])} blockedReason={pairs.length >= MAX_OPTIONS ? t("ed.b.val.pairsMax", { max: MAX_OPTIONS }) : right >= MAX_RIGHT_ITEMS ? t("ed.b.val.rightMax", { max: MAX_RIGHT_ITEMS }) : null} />
      <SectionAddButton label={t("ed.b.pairs.addExtra")} onClick={() => set("Distractors", [...extra, { ID: itemId(), Text: "" }])} blockedReason={right >= MAX_RIGHT_ITEMS ? t("ed.b.val.rightMax", { max: MAX_RIGHT_ITEMS }) : null} />
    </div>}
    {canReturn && <BackToBase base={baseNumber} filled={pairs.some((pair) => pair.Left.trim() || pair.Right.trim()) || extra.some((item) => item.Text.trim())} onReturn={takeBase} />}
    {inherited && <Inherited base={baseNumber} readOnly={readOnly} onSetOwn={() => {
      set("Pairs", pairs.map((pair) => ({ ...pair, LeftID: itemId(), RightID: itemId() })))
      set("Distractors", extra.map((item) => ({ ...item, ID: itemId() })))
    }} />}
  </div>
}

/** A short text checked by its right spellings and/or a regular expression the whole answer must match. */
export function AcceptedSpellings(props: Props) {
  const t = useT()
  const { path, answer, disabled, inherited, canReturn, takeBase, baseNumber, readOnly, set } = useAnswer(props)
  const listError = useFieldError(`${path}.Accept`)
  const accept = answer.Accept
  const shown = disabled || accept.length ? accept : [""]
  return <div className="min-w-0 space-y-3">
    <div className="space-y-2">
      <FieldLabel as="span" id={`${path}-accept`} text={t("ed.b.accept.title")} help={{ intro: t("ed.b.accept.help"), default: t("ed.b.accept.default") }} />
      <div role="group" aria-labelledby={`${path}-accept`} {...fieldProps(`${path}.Accept`, listError)} tabIndex={-1} className="space-y-1.5 focus-visible:outline-none">
          {shown.map((_, index) => <div key={index} className="group flex items-start gap-2">
            <div className="min-w-0 flex-1 space-y-1"><TextControl path={`${path}.Accept.${index}`} ariaLabel={t("ed.b.accept.item", { n: index + 1 })} disabled={disabled} maxLength={MAX_ANSWER_VALUE_LEN} /><FieldError path={`${path}.Accept.${index}`} /></div>
            {!disabled && accept.length > 0 && <RemoveAction ariaLabel={t("ed.b.accept.remove", { n: index + 1 })} onClick={() => set("Accept", accept.filter((_, i) => i !== index))} />}
          </div>)}
      </div>
      <FieldError path={`${path}.Accept`} />
      {!disabled && <div className="flex flex-wrap items-center gap-2 subtask-add-left">
        <SectionAddButton label={t("ed.b.accept.add")} onClick={() => set("Accept", [...shown, ""])} blockedReason={accept.length >= MAX_ACCEPT ? t("ed.b.val.answerMax", { max: MAX_ACCEPT }) : null} />
      </div>}
    </div>
    <div className="space-y-1">
      <FieldLabel text={t("ed.b.pattern.title")} htmlFor={fieldProps(`${path}.Pattern`, undefined).id} help={{ intro: t("ed.b.pattern.help"), default: t("ed.b.pattern.default") }} />
      <TextControl path={`${path}.Pattern`} disabled={disabled} mono maxLength={MAX_PATTERN} />
      <FieldError path={`${path}.Pattern`} />
    </div>
    {canReturn && <BackToBase base={baseNumber} filled={accept.some((value) => value?.trim()) || Boolean(answer.Pattern)} onReturn={takeBase} />}
    {inherited && <Inherited base={baseNumber} readOnly={readOnly} onSetOwn={() => { set("Accept", accept.length ? [...accept] : [""]); set("Pattern", answer.Pattern) }} />}
    {!disabled && <SpellingTester answer={answer} />}
  </div>
}

/** «Check a spelling»: the server judges it as it will judge a participant's answer. Nothing is saved. */
function SpellingTester({ answer }: { answer: AnswerFormValues }) {
  const t = useT()
  const id = useId()
  const [value, setValue] = useState("")
  const [busy, setBusy] = useState(false)
  // The verdict is about exactly this typed value and these rules: a change of either hides it.
  const rules = JSON.stringify([answer.Accept, answer.Pattern, answer.IgnoreCase, answer.Trim, value])
  const [result, setResult] = useState<{ rules: string; match?: boolean; error?: string } | null>(null)
  const shown = result?.rules === rules ? result : null
  async function check() {
    if (busy || !value) return
    setBusy(true)
    try {
      const { Match } = await checkAnswer({ Accept: answer.Accept.filter((item) => item.trim()), Pattern: answer.Pattern, IgnoreCase: answer.IgnoreCase, Trim: answer.Trim, Value: value })
      setResult({ rules, match: Match })
    } catch (failure) {
      setResult({ rules, error: exerciseErrorMessage(failure) })
    } finally {
      setBusy(false)
    }
  }
  return <div className="space-y-1">
    <FieldLabel text={t("ed.b.tester.title")} htmlFor={id} help={{ intro: t("ed.b.tester.help"), default: t("ed.b.tester.default") }} />
    <div className="flex flex-wrap items-center gap-2">
      <Input id={id} className="min-w-0 flex-1" value={value} autoComplete="off" spellCheck={false} aria-describedby={shown ? `${id}-result` : undefined} aria-invalid={shown?.error ? true : undefined}
        onChange={(event) => setValue(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); void check() } }} />
      <Button type="button" variant="outline" busy={busy} busyLabel={t("ed.b.tester.checking")} disabled={!value || busy} onClick={() => void check()}>{t("ed.b.tester.check")}</Button>
    </div>
    {shown && <p id={`${id}-result`} role="status" className={shown.error ? "text-xs font-medium text-destructive" : "text-xs font-medium"}>{shown.error ?? t(shown.match ? "ed.b.tester.match" : "ed.b.tester.noMatch")}</p>}
  </div>
}
