"use client"

import { CircleAlert, X } from "lucide-react"
import { useFormContext, useWatch } from "react-hook-form"
import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"
import type { DraftFormValues } from "@/lib/exerciseSchemas"
import { layoutProblems, withoutLayoutEntry, type LayoutProblem } from "@/lib/editor/schemaWarnings"

/** The names of the picture of the schema that nothing of the variant has (a file brought them): shown in red until the
 *  author corrects the file or removes them. */
export function LayoutProblems({ variantIndex, readOnly }: { variantIndex: number; readOnly: boolean }) {
  const t = useT()
  const { control, getValues, setValue } = useFormContext<DraftFormValues>()
  const path = `Variants.${variantIndex}.Topology.VisualRender` as const
  const devices = useWatch({ control, name: `Variants.${variantIndex}.Topology.Devices` }) ?? []
  const visual = useWatch({ control, name: path })
  const problems = layoutProblems(devices, visual)
  if (problems.length === 0) return null
  const text = (problem: LayoutProblem) => {
    const what = t(`ed.c.layout.section.${problem.section}`)
    if (problem.icon !== undefined) return t("ed.c.layout.icon", { icon: problem.icon, device: problem.device })
    if (problem.port !== undefined) return t("ed.c.layout.port", { what, port: problem.port, device: problem.device })
    return t("ed.c.layout.device", { what, device: problem.device })
  }
  return <div data-layout-problems className="mb-2 text-sm text-destructive">
    <p className="flex items-center gap-2 font-medium"><CircleAlert aria-hidden="true" className="h-4 w-4 shrink-0" />{t("ed.c.layout.title")}</p>
    <ul aria-label={t("ed.c.layout.title")} className="max-h-32 overflow-auto">
      {problems.map((problem) => <li key={`${problem.section} ${problem.key}`} className="flex items-center gap-2">
        <span className="min-w-0 [overflow-wrap:anywhere]">{text(problem)}</span>
        {!readOnly && <Button type="button" variant="ghost" size="icon" aria-label={t("ed.c.layout.remove", { entry: text(problem) })}
          onClick={() => setValue(path, withoutLayoutEntry(getValues(path) ?? {}, problem), { shouldDirty: true })}><X aria-hidden="true" className="h-4 w-4" /></Button>}
      </li>)}
    </ul>
  </div>
}
