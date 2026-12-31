"use client"

import { useFieldArray, useFormContext, useWatch } from "react-hook-form"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import type { TaskKind } from "@/api/exercises/model"
import { emptyTask, nextTaskKey, type TaskFormValues } from "@/lib/editor/schemas/task"
import { variantsLinkedFirst } from "./taskShared"
import { joinItem, moveItem, removeItem } from "@/lib/editor/steps"

/** The tasks of the current variant and the operations that apply to every variant (add, move, remove). */
export function useTaskList(variantIndex: number) {
  const form = useFormContext<DraftFormValues>()
  const { control, getValues, setValue } = form
  const name = `Variants.${variantIndex}.Tasks` as const
  const { fields, append, remove, move } = useFieldArray({ control, name })
  const rows = useWatch({ control, name }) ?? []

  const others = () => variantsLinkedFirst(form, variantIndex)

  function add(kind: TaskKind = "practice"): number {
    const task = emptyTask(nextTaskKey(getValues(name)), kind)
    others().forEach((index) => setValue(`Variants.${index}.Tasks`, [...getValues(`Variants.${index}.Tasks`), { ...task }], { shouldDirty: true }))
    append(task)
    return fields.length
  }

  /** Writes into the current variant what the steps changed, field by field, so the rows stay mounted. */
  function writeSteps(next: TaskFormValues[]): void {
    next.forEach((task, index) => {
      if (Boolean(getValues(`${name}.${index}.WithPrevious`)) !== Boolean(task.WithPrevious)) setValue(`${name}.${index}.WithPrevious`, task.WithPrevious, { shouldDirty: true })
      if (getValues(`${name}.${index}.Requires`).join() !== task.Requires.join()) setValue(`${name}.${index}.Requires`, task.Requires, { shouldDirty: true })
    })
  }

  /** The same change of the list in the other variants. */
  function inOthers(change: (list: TaskFormValues[]) => TaskFormValues[]): void {
    others().forEach((index) => setValue(`Variants.${index}.Tasks`, change(getValues(`Variants.${index}.Tasks`)), { shouldDirty: true }))
  }

  function moveTo(from: number, to: number): void {
    if (to < 0 || to >= fields.length) return
    const next = moveItem(getValues(name), from, to)
    inOthers((list) => moveItem(list, from, to))
    move(from, to)
    writeSteps(next)
  }

  /** Puts the item on the step of the one above it, or sets it apart, in every variant. */
  function joinAt(index: number, joined: boolean): void {
    inOthers((list) => joinItem(list, index, joined))
    writeSteps(joinItem(getValues(name), index, joined))
  }

  /** Removes the task from every variant and drops it from “Opens after” of the others. */
  function removeAt(taskIndex: number): void {
    const key = getValues(`${name}.${taskIndex}.Key`)
    const without = (list: TaskFormValues[]) => removeItem(list, taskIndex).map((task) => (task.Requires.includes(key) ? { ...task, Requires: task.Requires.filter((required) => required !== key) } : task))
    const next = without(getValues(name))
    inOthers(without)
    remove(taskIndex)
    writeSteps(next)
  }

  /** Names of the tasks that open after the task at `taskIndex`. */
  function dependentsOf(taskIndex: number): string[] {
    const key = rows[taskIndex]?.Key
    if (!key) return []
    return rows.filter((task) => task.Requires.includes(key)).map((task) => task.Name)
  }

  return { fields, rows, add, moveTo, joinAt, removeAt, dependentsOf }
}
