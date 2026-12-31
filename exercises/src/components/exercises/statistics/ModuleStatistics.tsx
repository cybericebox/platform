"use client"
import "@/styles/module-statistics.css"

import { useEffect, useState } from "react"
import { useWatch } from "react-hook-form"
import { taskDifficultyKey } from "@ui/difficulty/difficulty"
import type { ModuleStatistics as Statistics, TaskStatistics } from "@/api/exercises/statistics"
import { getVariantStats, type VariantStats } from "@/api/exercises/stats"
import { getLocale } from "@/lib/language"
import { pluralKey } from "@/lib/presetLabels"
import { useT } from "@/i18n/useT"
import { useEditor } from "../editor/kit"
import { kindLabel } from "../editor/tasks/TaskRail"
import { stepNumbers } from "@/lib/editor/steps"
import { railChoiceOf } from "../editor/tasks/taskShared"

const SHOWN_EVENTS = 3

/** How many teams got each variant of the published version; nothing when nobody got one or it cannot be read. */
function useVariantShare(moduleId: string | null) {
  const [read, setRead] = useState<{ id: string; versions: VariantStats[] } | null>(null)
  useEffect(() => {
    if (!moduleId) return
    let live = true
    Promise.resolve().then(() => getVariantStats(moduleId)).then((versions) => { if (live) setRead({ id: moduleId, versions: versions ?? [] }) }, () => {})
    return () => { live = false }
  }, [moduleId])
  const versions = read && read.id === moduleId ? read.versions : []
  const variants = (versions.find((version) => version.Status === "published") ?? versions[0])?.Variants ?? []
  // Under 5 teams the server tells no figure of a variant: say so, never a row of zeros.
  if (variants.some((variant) => variant.Shown === false)) return "few" as const
  const total = variants.reduce((sum, variant) => sum + variant.Issued, 0)
  return total ? variants.map((variant) => ({ number: variant.Number, issued: variant.Issued, share: variant.Issued / total })) : null
}

/** «3 days ago», «yesterday», in the language of the reader. */
function ago(iso: string, now: Date): string {
  const day = (value: Date) => new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime()
  const days = Math.round((day(new Date(iso)) - day(now)) / 86_400_000)
  const format = new Intl.RelativeTimeFormat(getLocale(), { numeric: "auto" })
  return days > -31 ? format.format(days, "day") : days > -365 ? format.format(Math.round(days / 30), "month") : format.format(Math.round(days / 365), "year")
}

/** «Where it is used»: the events of the module, a card of the column beside the figures. */
export function ModuleUsage({ statistics }: { statistics: Statistics }) {
  const t = useT()
  const [all, setAll] = useState(false)
  const events = all ? statistics.EventList : statistics.EventList.slice(0, SHOWN_EVENTS)
  const more = statistics.EventList.length - SHOWN_EVENTS
  return <section className="general-section module-stats-events" aria-labelledby="module-stats-events">
      <h2 id="module-stats-events" className="general-section-title">{t("exercises.stats.where")}</h2>
      {events.length > 0 && <ul className="general-people">{events.map((event) => <li key={event.ID}>
        <span className="min-w-0 truncate" data-overflow-tip={event.Name}>{event.Name}</span>
        {event.StartAt && <time className="shrink-0 text-xs text-muted-foreground" dateTime={event.StartAt}>{new Date(event.StartAt).toLocaleDateString(getLocale())}</time>}
      </li>)}</ul>}
      {more > 0 && !all && <button type="button" className="self-start text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground" onClick={() => setAll(true)}>{t("exercises.grants.more", { count: more })}</button>}
      {statistics.OtherEvents > 0 && <p className="text-xs text-muted-foreground">{t(pluralKey("exercises.stats.others", statistics.OtherEvents), { count: statistics.OtherEvents })}</p>}
    </section>
}

/** The figures of a module in events, above its contents on «General»: totals and task by task. */
export function ModuleStatistics({ statistics, moduleId }: { statistics: Statistics; moduleId: string }) {
  const t = useT()
  const { form, variantIndex, goTo } = useEditor()
  const tasks = useWatch({ control: form.control, name: `Variants.${variantIndex}.Tasks` }) ?? []
  const steps = stepNumbers(tasks)
  const [now] = useState(() => new Date())
  const { variantCount } = useEditor()
  const given = useVariantShare(variantCount > 1 ? moduleId : null)
  const byName = new Map(statistics.Tasks.map((task) => [task.Name, task]))
  const most = Math.max(1, ...statistics.Tasks.map((task) => task.Teams))
  const withheld = statistics.Tasks.some((task) => !task.Shown)
  const time = (seconds: number | null) => seconds === null ? "—" : seconds < 3600 ? t("exercises.book.duration.minutes", { n: Math.max(1, Math.round(seconds / 60)) }) : t("exercises.book.duration.hours", { n: (Math.round(seconds / 360) / 10).toLocaleString(getLocale()) })
  const figures = (found: TaskStatistics | undefined) => {
    const shown = found?.Shown ? found : null
    return [
      { key: "teams", value: shown ? shown.Teams : "—" },
      { key: "solved", value: shown ? `${shown.Solved} · ${shown.Teams ? Math.round(shown.Solved / shown.Teams * 100) : 0}%` : "—" },
      { key: "attempts", value: shown ? shown.Attempts : "—" },
      { key: "median", value: shown ? time(shown.MedianSolveSeconds) : "—" },
      { key: "hinted", value: shown ? shown.Hinted : "—" },
    ]
  }
  const numbers = statistics.Tasks.some((task) => task.Shown)
  return <div className="module-stats">
    <dl className="module-stats-totals">
      <div className="general-section"><dt>{t("exercises.stats.events")}</dt><dd>{statistics.Events}</dd></div>
      <div className="general-section"><dt>{t("exercises.stats.teams")}</dt><dd>{statistics.Teams}</dd></div>
      {typeof statistics.SolvedAll === "number" && Boolean(statistics.SolvedAllOf) && <div className="general-section"><dt>{t("exercises.stats.solvedAll")}</dt><dd>{Math.round(statistics.SolvedAll / statistics.SolvedAllOf! * 100)}%
        <span className="block text-xs font-normal text-muted-foreground">{t("exercises.stats.solvedAllOf", { solved: statistics.SolvedAll, teams: statistics.SolvedAllOf! })}</span></dd></div>}
      <div className="general-section"><dt>{t("exercises.stats.lastUsed")}</dt><dd>{statistics.LastUsedAt ? <time dateTime={statistics.LastUsedAt}>{ago(statistics.LastUsedAt, now)}</time> : "—"}</dd></div>
    </dl>
    <section className="general-section module-stats-tasks" aria-labelledby="module-stats-tasks">
      <div className="module-stats-head">
        <h2 id="module-stats-tasks" className="general-section-title">{t("exercises.stats.tasks")}</h2>
        {/* the two colours of the bar, in words */}
        {numbers && <p className="module-stats-legend"><span data-bar="tried">{t("exercises.stats.legendTried")}</span><span data-bar="solved">{t("exercises.stats.legendSolved")}</span></p>}
      </div>
      {withheld && <p className="text-xs text-muted-foreground">{t("exercises.stats.tooFew")}</p>}
      <table className={numbers ? undefined : "module-stats-plain"}>
        <thead className={numbers ? undefined : "sr-only"}><tr><th>{t("exercises.stats.task")}</th>{numbers && <><th aria-hidden="true" />{figures(undefined).map(({ key }) => <th key={key} className="module-stats-n">{t(`exercises.stats.${key === "teams" ? "tried" : key}`)}</th>)}</>}</tr></thead>
        <tbody>
          {tasks.map((task, index) => {
            const number = steps[index]
            const found = byName.get(task.Name)
            return <tr key={task.Key}>
              <td className="module-stats-name" data-joined={number === null ? "" : undefined}>
                <button type="button" onClick={() => goTo({ tab: "tasks", variant: variantIndex, task: index })}>{number === null ? "" : `${number}. `}{task.Name || t("ed.b.rail.numbered", { n: index + 1 })}</button>
                <span>{kindLabel(railChoiceOf(task))}{task.Kind !== "theory" && task.Difficulty ? ` · ${t(taskDifficultyKey(task.Difficulty))}` : ""}</span>
              </td>
              {numbers && <>
                <td className="module-stats-bar" aria-hidden="true">{found?.Shown && <span><i style={{ width: `${found.Teams / most * 100}%` }} /><b style={{ width: `${found.Solved / most * 100}%` }} /></span>}</td>
                {figures(found).map(({ key, value }) => <td key={key} className="module-stats-n" data-label={t(`exercises.stats.${key === "teams" ? "tried" : key}`)}>{value}</td>)}
              </>}
            </tr>
          })}
        </tbody>
      </table>
    </section>
    {given && <section className="general-section module-stats-variants" aria-labelledby="module-stats-variants">
      <h2 id="module-stats-variants" className="general-section-title">{t("exercises.stats.variants")}</h2>
      {given === "few" ? <p className="text-xs text-muted-foreground">{t("exercises.stats.tooFew")}</p> : <ul>{given.map((variant) => <li key={variant.number}>
        <span>{t("ed.a.general.contents.variant", { n: variant.number })}</span>
        <span className="text-xs text-muted-foreground">{t(pluralKey("exercises.stats.issued", variant.issued), { count: variant.issued })} · {Math.round(variant.share * 100)}%</span>
        <span className="module-stats-share" aria-hidden="true"><b style={{ width: `${variant.share * 100}%` }} /></span>
      </li>)}</ul>}
    </section>}
  </div>
}
