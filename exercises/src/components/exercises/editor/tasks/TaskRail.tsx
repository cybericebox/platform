"use client"

import { useT } from "@/i18n/useT"
import { Activity, ArrowDown, ArrowUp, BookOpen, ChevronDown, CircleDot, Combine, Ellipsis, FileText, Flag, GripVertical, Link2, ListChecks, Plus, SplitSquareVertical, Trash2 } from "lucide-react"
import { useRef, useState } from "react"
import { t } from "@/i18n/t"
import { Button } from "@/components/ui/button"
import { HoverTooltip } from "@/components/ui/hover-tooltip"
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@ui/controls/dropdown-menu"
import { pluralKey } from "@/lib/presetLabels"
import type { TaskFormValues } from "@/lib/editor/schemas/task"
import { stepsOf } from "@/lib/editor/steps"
import type { TaskKind } from "@/api/exercises/model"
import { railChoiceOf, type CheckChoice } from "./taskShared"

export const KIND_ICON = { flag: Flag, text: FileText, one: CircleDot, many: ListChecks, match: Link2, state: Activity, theory: BookOpen } as const

export const kindLabel = (choice: CheckChoice | "theory") => t(`ed.b.kind.${choice}`)

/** What can be added: something to do, or something to read. */
const ADD_KINDS: TaskKind[] = ["practice", "theory"]

/** Both kinds in sight, each saying what it is: a theory task must be as easy to find as a practice one. */
export function AddButtons({ onAdd }: { onAdd: (kind: TaskKind) => void }) {
  const t = useT()
  return <div role="group" aria-label={t("ed.b.rail.add")} className="rail-add-group">
    <p aria-hidden="true" className="rail-add-title">{t("ed.b.rail.add")}</p>
    {ADD_KINDS.map((kind) => {
      const Icon = kind === "theory" ? BookOpen : Flag
      return <button key={kind} type="button" className="rail-add" aria-label={t("ed.b.rail.addKind", { kind: t(`ed.b.kind.${kind}`) })} onClick={() => onAdd(kind)}>
        <Icon aria-hidden="true" className="h-4 w-4 shrink-0" />
        <span className="min-w-0"><span className="block font-medium text-foreground">{t(`ed.b.kind.${kind}`)}</span><span className="block text-xs">{t(`ed.b.rail.addHint.${kind}`)}</span></span>
      </button>
    })}
  </div>
}

/** "Flag · after 1, 2" — the second line of a rail item. */
export function railMeta(task: TaskFormValues, tasks: TaskFormValues[]): string {
  const steps = stepsOf(tasks)
  const after = [...new Set(task.Requires.map((key) => tasks.findIndex((candidate) => candidate.Key === key)).filter((n) => n >= 0).map((n) => steps[n] + 1))]
  const kind = kindLabel(railChoiceOf(task))
  return after.length ? `${kind} · ${t("ed.b.rail.after", { list: after.join(", ") })}` : kind
}

const taskName = (task: TaskFormValues, index: number) => task.Name.trim() || t("ed.b.rail.numbered", { n: index + 1 })

/**
 * The rail of the subtasks (D1): number, name (the full name in a tooltip), kind of check and "after N". It does not scroll
 * with the form. On a phone it is one picker. Actions (order, removal) show on hover or focus.
 */
export function TaskRail({ rows, selected, onSelect, editable, phone, onAdd, onMove, onJoin, onRemove }: {
  rows: TaskFormValues[]
  selected: number
  onSelect: (index: number) => void
  editable: boolean
  phone: boolean
  onAdd: (kind: TaskKind) => void
  onMove: (from: number, to: number) => void
  onJoin: (index: number, joined: boolean) => void
  onRemove: (index: number) => void
}) {
  const t = useT()
  const dragged = useRef<number | null>(null)
  const [over, setOver] = useState<number | null>(null)
  const steps = stepsOf(rows)
  const joinLabel = (index: number) => t(rows[index]?.WithPrevious ? "ed.b.rail.split" : "ed.b.rail.join")
  if (phone) {
    const current = rows[selected]
    return <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <button type="button" className="subtasks-picker" aria-label={t("ed.b.rail.pick", { n: (steps[selected] ?? 0) + 1, name: current ? taskName(current, selected) : "" })}>
          <span className="min-w-0 flex-1 truncate">{t("ed.b.rail.pickerValue", { n: (steps[selected] ?? 0) + 1, name: current ? taskName(current, selected) : "" })}</span>
          <span className="shrink-0 text-xs text-muted-foreground">{t(pluralKey("ed.b.rail.count", rows.length), { count: rows.length })}</span>
          <ChevronDown aria-hidden="true" className="h-4 w-4 shrink-0" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-[60dvh] w-[var(--radix-dropdown-menu-trigger-width)] overflow-y-auto">
        <DropdownMenuRadioGroup value={String(selected)} onValueChange={(value) => onSelect(Number(value))}>
          {rows.map((task, index) => <DropdownMenuRadioItem key={task.Key || index} value={String(index)} className={index > 0 && task.WithPrevious ? "pl-10" : undefined}>{index > 0 && task.WithPrevious ? taskName(task, index) : t("ed.b.rail.pickerValue", { n: steps[index] + 1, name: taskName(task, index) })}</DropdownMenuRadioItem>)}
        </DropdownMenuRadioGroup>
        {editable && <>
          <DropdownMenuSeparator />
          {selected > 0 && <DropdownMenuItem className="gap-2" onSelect={() => onJoin(selected, !current?.WithPrevious)}>{current?.WithPrevious ? <SplitSquareVertical aria-hidden="true" className="h-4 w-4" /> : <Combine aria-hidden="true" className="h-4 w-4" />}{joinLabel(selected)}</DropdownMenuItem>}
          {ADD_KINDS.map((kind) => <DropdownMenuItem key={kind} className="gap-2" onSelect={() => onAdd(kind)}><Plus aria-hidden="true" className="h-4 w-4" />{t("ed.b.rail.addKind", { kind: t(`ed.b.kind.${kind}`) })}</DropdownMenuItem>)}
        </>}
      </DropdownMenuContent>
    </DropdownMenu>
  }
  return <nav aria-label={t("ed.b.rail.aria")} className="subtasks-rail" data-testid="task-rail">
    <div className="subtasks-rail-head"><h3>{t("ed.b.rail.title", { count: rows.length })}</h3></div>
    <ul>
      {rows.map((task, index) => {
        const Icon = KIND_ICON[railChoiceOf(task)]
        const meta = railMeta(task, rows)
        // Dragged into place with the pointer; the menu moves it from the keyboard.
        return <li key={task.Key || index} className="group subtasks-item" draggable={editable} data-drop={over === index ? "" : undefined} data-joined={index > 0 && task.WithPrevious ? "" : undefined}
          onDragStart={(event) => { dragged.current = index; event.dataTransfer.effectAllowed = "move"; event.dataTransfer.setData("text/plain", String(index)) }}
          onDragOver={(event) => { if (dragged.current !== null) { event.preventDefault(); setOver(index) } }}
          onDrop={(event) => { event.preventDefault(); if (dragged.current !== null && dragged.current !== index) onMove(dragged.current, index); dragged.current = null; setOver(null) }}
          onDragEnd={() => { dragged.current = null; setOver(null) }}>
          {/* what says the row can be dragged; the keyboard moves it from the menu */}
          {editable && rows.length > 1 && <span aria-hidden="true" className="row-reveal subtasks-grip"><GripVertical className="h-4 w-4" /></span>}
          <HoverTooltip text={taskName(task, index)} truncated className="subtasks-tip">
            <button type="button" className="subtasks-btn" aria-current={index === selected ? "page" : undefined} onClick={() => onSelect(index)} aria-label={`${taskName(task, index)}. ${meta}`}>
              <span className="subtasks-num" aria-hidden="true">{index > 0 && task.WithPrevious ? "" : steps[index] + 1}</span>
              <span className="subtasks-text">
                <span className="truncate">{task.Name.trim() || <span className="text-placeholder">{t("ed.b.unnamed")}</span>}</span>
                <span className="subtasks-meta truncate"><Icon aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />{meta}</span>
              </span>
            </button>
          </HoverTooltip>
          {editable && <span className="row-reveal subtasks-remove">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button type="button" variant="ghost" size="icon" className="h-8 w-8" aria-label={t("ed.b.rail.actions")} aria-haspopup="menu"><Ellipsis aria-hidden="true" className="h-4 w-4" /></Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-64">
                {index > 0 && <DropdownMenuItem className="gap-2" onSelect={() => onJoin(index, !task.WithPrevious)}>{task.WithPrevious ? <SplitSquareVertical aria-hidden="true" className="h-4 w-4" /> : <Combine aria-hidden="true" className="h-4 w-4" />}{joinLabel(index)}</DropdownMenuItem>}
                {index > 0 && <DropdownMenuItem className="gap-2" onSelect={() => onMove(index, index - 1)}><ArrowUp aria-hidden="true" className="h-4 w-4" />{t("ed.b.rail.moveUp")}</DropdownMenuItem>}
                {index < rows.length - 1 && <DropdownMenuItem className="gap-2" onSelect={() => onMove(index, index + 1)}><ArrowDown aria-hidden="true" className="h-4 w-4" />{t("ed.b.rail.moveDown")}</DropdownMenuItem>}
                {rows.length > 1 && <>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem className="gap-2 text-destructive focus:text-destructive" onSelect={() => onRemove(index)}><Trash2 aria-hidden="true" className="h-4 w-4" />{t("ed.b.rail.remove")}</DropdownMenuItem>
                </>}
              </DropdownMenuContent>
            </DropdownMenu>
          </span>}
        </li>
      })}
    </ul>
    {editable && <AddButtons onAdd={onAdd} />}
  </nav>
}
