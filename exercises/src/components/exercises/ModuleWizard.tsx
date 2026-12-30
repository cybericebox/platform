"use client"

import { useRouter } from "next/navigation"
import { useId, useRef, useState } from "react"
import { BrainCircuit, FileArchive, PencilLine } from "lucide-react"
import type { ExerciseAccess } from "@/api/exercises/access"
import { createExercise, type Exercise } from "@/api/exercises/catalog"
import { saveDraft, type Difficulty } from "@/api/exercises/versions"
import { TagInput } from "@/components/exercises/TagInput"
import { FieldLabel } from "@/components/ui/field-label"
import { Input } from "@/components/ui/input"
import { Segmented } from "@/components/ui/segmented"
import { SelectMenu } from "@ui/controls/select-menu"
import { Switch } from "@/components/ui/switch"
import { Textarea } from "@ui/controls/textarea"
import RichTextEditor from "@/components/editor/RichTextEditor"
import { answerValueError } from "@/lib/editor/schemas/task"
import { richTextHasContent } from "@/lib/hintText"
import { Wizard, type WizardStep } from "@/components/ui/wizard"
import { useT } from "@/i18n/useT"
import { DIFFICULTY_LEVELS } from "@/lib/catalogList"
import { emptyTask, taskSchema } from "@/lib/editor/schemas/task"
import { DEFAULT_EDITOR_POSITION, rememberEditorPosition } from "@/lib/editorPosition"
import { exerciseErrorMessage } from "@/lib/exerciseErrors"
import { exerciseHref } from "@/lib/exerciseRoutes"
import { defaultOwner, infrastructureAllowed, ownerOptions } from "@/lib/exerciseRights"
import { emptyDraft, identitySchema, toSaveDraftInput } from "@/lib/exerciseSchemas"
import { cn } from "@/utils/cn"
import {taskDifficultyKey} from "@ui/difficulty/difficulty"

type TaskKind = "practice" | "theory"
type Way = "own" | "brain" | "archive"
/** No owner chosen yet: "" is the catalog. */
const NONE = "none"
const WAYS = { own: PencilLine, brain: BrainCircuit, archive: FileArchive }

/**
 * A new module step by step: how it is made, what it is and its first task. The module is stored as a working copy and
 * opens in the editor, where everything else is filled in. Cyber Brain and an archive have places of their own.
 */
export function ModuleWizard({ access, eventId, userId, brain, canImport, onImport, onClose }: {
  access: ExerciseAccess
  /** The event the list is narrowed to: it is offered as the owner. */
  eventId: string | null
  userId: string | null
  brain: boolean
  canImport: boolean
  onImport: () => void
  onClose: () => void
}) {
  const t = useT()
  const router = useRouter()
  const ids = useId()
  const ways: Way[] = ["own", ...(brain ? ["brain" as const] : []), ...(canImport ? ["archive" as const] : [])]
  const [way, setWay] = useState<Way>("own")
  const owners = ownerOptions(access, t("exercises.owner.catalog"))
  const [owner, setOwner] = useState<string | null>(() => defaultOwner(access, eventId))
  const [name, setName] = useState("")
  const [description, setDescription] = useState("")
  const [tags, setTags] = useState<string[]>([])
  const [kind, setKind] = useState<TaskKind>("practice")
  const [taskName, setTaskName] = useState("")
  const [level, setLevel] = useState<Difficulty | "">("")
  const [lab, setLab] = useState(false)
  const [text, setText] = useState<Record<string, unknown> | null>(null)
  const [flag, setFlag] = useState("")
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const created = useRef<Exercise | null>(null)

  const labAllowed = infrastructureAllowed(access, owner || null)
  const settle = (key: string) => setErrors((now) => ({ ...now, [key]: "" }))

  function checkModule(): boolean {
    const found = identitySchema.safeParse({ Name: name, Description: description, Tags: tags })
    const next: Record<string, string> = {}
    if (!found.success) for (const issue of found.error.issues) next[String(issue.path[0])] ??= issue.message
    if (owner === null) next.Owner = t("exercises.create.ownerRequired")
    setErrors(next)
    return Object.keys(next).length === 0
  }
  function checkTask(): boolean {
    const found = taskSchema.shape.Name.safeParse(taskName)
    const wrongFlag = kind === "practice" && flag.trim() ? answerValueError("flag", flag.trim()) : null
    setErrors({ ...(found.success ? {} : { Task: found.error.issues[0].message }), ...(wrongFlag ? { Flag: wrongFlag } : {}) })
    return found.success && !wrongFlag
  }

  async function submit() {
    setBusy(true)
    setError("")
    try {
      // A module made by an earlier try is not made twice.
      const made = created.current ??= await createExercise({ ...identitySchema.parse({ Name: name, Description: description, Tags: tags }), ...(owner ? { OwnerEventID: owner } : {}) })
      const draft = emptyDraft()
      const task = { ...emptyTask("task_1", kind), Name: taskName.trim() }
      if (kind === "practice") {
        task.Difficulty = level
        if (richTextHasContent(text)) task.Description = text
        if (flag.trim()) task.Check.Answer.Values = [flag.trim()]
      }
      draft.Variants[0].Tasks = [task]
      await saveDraft(made.ID, toSaveDraftInput(draft), made.DraftRevision ?? "")
      if (userId) rememberEditorPosition(userId, made.ID, { ...DEFAULT_EDITOR_POSITION, tab: lab && labAllowed && kind === "practice" ? "infrastructure" : "tasks" })
      router.push(`${exerciseHref(made.ID)}&edit=1`)
    } catch (cause) {
      setBusy(false)
      setError(exerciseErrorMessage(cause))
    }
  }

  const message = (key: string) => errors[key] ? <p id={`${ids}-${key}`} role="alert" className="mt-1 text-xs font-medium text-destructive">{errors[key]}</p> : null
  const invalid = (key: string) => ({ "aria-invalid": Boolean(errors[key]) || undefined, "aria-describedby": errors[key] ? `${ids}-${key}` : undefined })

  const steps: WizardStep[] = [
    ...(ways.length > 1 ? [{ key: "way", title: t("exercises.create.step.way"), check: () => {
      if (way === "brain") { router.push("/assistant/"); return false }
      if (way === "archive") { onImport(); return false }
      return true
    }, content: <div role="radiogroup" aria-label={t("exercises.create.step.way")} className={cn("grid gap-4", ways.length > 2 ? "md:grid-cols-3" : "md:grid-cols-2")}>
      {ways.map((value) => {
        const Icon = WAYS[value]
        return <label key={value} className={cn("flex cursor-pointer items-start gap-3 rounded-lg border p-4 hover:bg-accent has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring", way === value ? "border-[var(--ib-action)]" : "border-border")}>
          <input type="radio" name={`${ids}-way`} className="sr-only" checked={way === value} onChange={() => setWay(value)} />
          <span aria-hidden="true" className="flex h-5 w-4 shrink-0 items-center justify-center"><span className={cn("h-2 w-2 rounded-full", way === value && "bg-[var(--ib-action)]")} /></span>
          <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-muted-foreground" />
          <span className="min-w-0"><span className="block text-sm font-medium text-foreground">{t(`exercises.create.way.${value}`)}</span><span className="mt-0.5 block text-sm text-muted-foreground">{t(`exercises.create.way.${value}.help`)}</span></span>
        </label>
      })}
    </div> }] : []),
    { key: "module", title: t("exercises.create.step.module"), check: checkModule, content: <div className="grid flex-1 content-start gap-x-8 gap-y-4 md:grid-cols-2">
      <div className="grid content-start gap-4">
      <div><FieldLabel htmlFor={`${ids}-name`} text={t("admin.ex.field.name")} required />
        <Input id={`${ids}-name`} autoFocus aria-required value={name} {...invalid("Name")} onChange={(event) => { settle("Name"); setName(event.target.value) }} />{message("Name")}</div>
      <div><FieldLabel htmlFor={`${ids}-tags`} text={t("exercises.create.tags")} helpText={t("exercises.create.tagsHelp")} />
        <TagInput id={`${ids}-tags`} value={tags} onChange={(next) => { settle("Tags"); setTags(next) }} {...invalid("Tags")} />{message("Tags")}</div>
      {owners.length > 1 && <div><FieldLabel as="span" className="mb-1" text={t("exercises.create.owner")} required helpText={t("exercises.create.ownerHelp")} />
        <SelectMenu ariaLabel={t("exercises.create.owner")} className="w-full" value={owner ?? NONE} placeholder={t("exercises.create.ownerPick")} onChange={(value) => { settle("Owner"); setOwner(value) }} options={owners.map(({ value, label }) => ({ value, label }))} />{message("Owner")}</div>}
      </div>
      <div><FieldLabel htmlFor={`${ids}-description`} text={t("exercises.create.description")} helpText={t("exercises.create.descriptionHelp")} />
        <Textarea id={`${ids}-description`} rows={9} value={description} {...invalid("Description")} onChange={(event) => { settle("Description"); setDescription(event.target.value) }} />{message("Description")}</div>
    </div> },
    { key: "task", title: t("exercises.create.step.task"), check: checkTask, content: <div className="grid gap-x-8 gap-y-4 md:grid-cols-2">
      <div className="grid content-start gap-4 sm:grid-cols-[1fr_12rem]">
        <div><FieldLabel htmlFor={`${ids}-task`} text={t("exercises.create.taskName")} required />
          <Input id={`${ids}-task`} autoFocus aria-required value={taskName} {...invalid("Task")} onChange={(event) => { settle("Task"); setTaskName(event.target.value) }} />{message("Task")}</div>
        {kind === "practice" && <div><FieldLabel as="span" className="mb-1" text={t("exercises.create.level")} />
          <SelectMenu ariaLabel={t("exercises.create.level")} className="w-full" value={level} onChange={(value) => setLevel(value as Difficulty)} placeholder={t("ed.b.difficulty.none")} options={DIFFICULTY_LEVELS.map((value) => ({ value, label: t(taskDifficultyKey(value)) }))} /></div>}
        <div className="sm:col-span-2"><FieldLabel as="span" className="mb-1" text={t("exercises.create.kind")} helpText={t("exercises.create.kindHelp")} />
          <Segmented ariaLabel={t("exercises.create.kind")} value={kind} onChange={(value) => setKind(value as TaskKind)} options={(["practice", "theory"] as const).map((value) => ({ value, label: t(`exercises.create.kind.${value}`) }))} /></div>
        {kind === "practice" && <div className="sm:col-span-2"><FieldLabel htmlFor={`${ids}-flag`} text={t("ed.b.kind.flag")} helpText={t("exercises.create.flagHelp")} />
          <Input id={`${ids}-flag`} className="font-mono" placeholder={t("ed.b.answer.inputHint.phFlag")} spellCheck={false} autoComplete="off" value={flag} {...invalid("Flag")} onChange={(event) => { settle("Flag"); setFlag(event.target.value) }} />{message("Flag")}</div>}
        {kind === "practice" && labAllowed && <label className="flex cursor-pointer sm:col-span-2 items-start gap-3 rounded-lg border border-border p-4">
        <Switch checked={lab} onCheckedChange={setLab} aria-label={t("exercises.create.lab")} className="mt-0.5" />
        <span className="min-w-0"><span className="block text-sm font-medium text-foreground">{t("exercises.create.lab")}</span><span className="mt-0.5 block text-sm text-muted-foreground">{t("exercises.create.labHelp")}</span></span>
      </label>}
      </div>
      {kind === "practice" && <div className="flex min-h-0 flex-col"><FieldLabel as="span" className="mb-1" text={t("admin.exTask.description")} helpText={t("exercises.create.textHelp")} />
        <RichTextEditor ariaLabel={t("admin.exTask.description")} value={text} onChange={setText} minHeightClassName="min-h-52" /></div>}
    </div> },
  ]
  return <Wizard broad title={t("exercises.create.title")} steps={steps} submitLabel={t("exercises.create.submit")} busy={busy} busyLabel={t("exercises.create.busy")} error={error}
    dirty={!!(name || description || tags.length || taskName || level || text || flag || lab) || way !== "own" || kind !== "practice" || owner !== defaultOwner(access, eventId)} onSubmit={submit} onClose={onClose} />
}
