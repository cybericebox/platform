"use client"

import type { ReactNode } from "react"

// The page types of the page standard (5) besides the form page (FormPage.tsx). Each takes the page head (PageHeader)
// first, then its tabs as a row of their own, then its content.

type Frame = { head?: ReactNode; tabs?: ReactNode; children: ReactNode }
const frame = (kind: string, { head, tabs, children }: Frame) => <div className={`ib-page ib-page--${kind}`}>{head}{tabs}{children}</div>

/** A table over the whole width and height: the table's frame fills what the head and the tabs leave. */
export function TablePage(props: Frame) {
  return frame("table", props)
}

/** An overview (home): blocks over the whole width, each as wide as it asks (data-wide: the whole row). */
export function OverviewPage({ children, ...props }: Frame) {
  return frame("overview", { ...props, children: <div className="ib-page__blocks">{children}</div> })
}

/** One object (a person, an event, a module): title, facts, tabs, content. */
export function ObjectPage({ head, facts, tabs, children }: Frame & { facts?: { label: ReactNode; value: ReactNode }[] }) {
  return frame("object", { head: <>{head}{!!facts?.length && <dl className="ib-page__facts">{facts.map((fact, index) => <div key={index}><dt>{fact.label}</dt><dd>{fact.value}</dd></div>)}</dl>}</>, tabs, children: <div className="ib-page__body">{children}</div> })
}

/** An editor: the same head, below it its own layout over all that is left. */
export function EditorPage(props: Frame) {
  return frame("editor", props)
}
