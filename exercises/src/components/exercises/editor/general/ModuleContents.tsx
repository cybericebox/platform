"use client"

import type { ReactNode } from "react"
import { useT } from "@/i18n/useT"
import { useWatch } from "react-hook-form"
import { ChevronRight } from "lucide-react"
import { taskDifficultyKey } from "@ui/difficulty/difficulty"
import { kindLabel } from "../tasks/TaskRail"
import { railChoiceOf } from "../tasks/taskShared"
import { useEditor } from "../kit"
import { stepNumbers } from "@/lib/editor/steps"
import { nodeDevices } from "./wizardModel"

/** What the module holds, seen at a glance on «General»: its tasks and the machines of its laboratory. Each row opens its place. `children` stand under the machines. */
export function ModuleContents({ tasksShown = false, unused = false, children }: { /** The tasks already stand in the figures above. */ tasksShown?: boolean; /** No event has taken the module yet. */ unused?: boolean; children?: ReactNode }) {
  const t = useT()
  const { form, variantIndex, variantCount, goTo } = useEditor()
  const variant = useWatch({ control: form.control, name: `Variants.${variantIndex}` })
  if (!variant) return null
  const machines = nodeDevices(variant)
  const numbers = stepNumbers(variant.Tasks)
  const of = variantCount > 1 ? <span className="general-contents-variant">{t("ed.a.general.contents.variant", { n: variantIndex + 1 })}</span> : null
  if (!variant.Tasks.length && !machines.length && !unused && !children) return null
  return <div className="general-contents">
    {!tasksShown && variant.Tasks.length > 0 && <section className="general-section" aria-labelledby="general-tasks">
      <h2 id="general-tasks" className="general-section-title">{t("ed.a.general.contents.tasks", { count: variant.Tasks.length })}{of}</h2>
      <ol className="general-rows">
        {variant.Tasks.map((task, index) => <li key={task.Key} data-joined={numbers[index] === null ? "" : undefined}>
          <button type="button" onClick={() => goTo({ tab: "tasks", variant: variantIndex, task: index })}>
            <span className="general-row-n" aria-hidden="true">{numbers[index]}</span>
            <span className="general-row-name">{task.Name || t("ed.b.rail.numbered", { n: index + 1 })}</span>
            <span className="general-row-meta">{kindLabel(railChoiceOf(task))}{task.Kind !== "theory" && task.Difficulty ? ` · ${t(taskDifficultyKey(task.Difficulty))}` : ""}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        </li>)}
      </ol>
    </section>}
    {machines.length > 0 && <section className="general-section" aria-labelledby="general-machines">
      <h2 id="general-machines" className="general-section-title">{t("ed.a.general.contents.machines", { count: machines.length })}{of}</h2>
      <ul className="general-rows">
        {machines.map((device) => <li key={device.ID}>
          <button type="button" onClick={() => goTo({ tab: "infrastructure", variant: variantIndex, node: device.ID })}>
            <span className="general-row-name">{device.Name}</span>
            {/* the digest of a pinned image says nothing at a glance */}
            <span className="general-row-meta">{device.Image.split("@")[0]}</span>
            <ChevronRight aria-hidden="true" />
          </button>
        </li>)}
      </ul>
    </section>}
    {children}
    {unused && <section className="general-section" aria-labelledby="general-unused">
      <h2 id="general-unused" className="general-section-title">{t("exercises.stats.unused")}</h2>
      <p className="text-xs text-muted-foreground">{t("exercises.stats.unusedHint")}</p>
    </section>}
  </div>
}
