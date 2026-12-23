"use client"

import React, { createContext, use, useEffect } from "react"
import { ArrowLeft } from "lucide-react"

import { Card } from "@/components/ui/card"

import { useT } from "@/i18n/useT"

/** The pages of "Sign-in and security" (?section=), one per point of its list. */
export const SECTIONS = ["email", "password", "passkeys", "google", "two-step", "recovery", "sessions"] as const
export type Section = (typeof SECTIONS)[number]

export const sectionOf = (value: string | null): Section | null => SECTIONS.find((key) => key === value) ?? null

export type Tone = "warn" | "ok" | "danger"

/** What the list says about a point. */
export type RowInfo = {
  /** undefined while the state is still loading. */
  state?: string
  tone?: Tone
  /** A second remark beside the state. */
  note?: string
  noteTone?: Tone
  /** The point has no row at all. */
  absent?: boolean
}

export const SecurityContext = createContext<{
  active: Section | null
  report: (key: Section, info: RowInfo) => void
  back: () => void
  open: (key: Section) => void
  /** Signed in with a recovery code: the lost factor is replaced on the two-step page. */
  recover: () => void
}>({ active: null, report: () => {}, back: () => {}, open: () => {}, recover: () => {} })

export const useSecurity = () => use(SecurityContext)

/** Tells the list what to say about a point; the page that knows the data calls it. */
export function useRowInfo(key: Section, { state, tone, note, noteTone, absent }: RowInfo) {
  const { report } = useSecurity()
  useEffect(() => {
    report(key, { state, tone, note, noteTone, absent })
  }, [report, key, state, tone, note, noteTone, absent])
}

export const titleId = (key: Section) => `security-${key}-title`

/**
 * The page of one point: back and title in one line, at most one sentence, then the form or list. It stays mounted
 * while another page or the list is shown, so typed text and loaded data survive going back and forth.
 */
export function SecurityPage({ section, title, hint, children }: {
  section: Section
  title: string
  hint?: React.ReactNode
  children: React.ReactNode
}) {
  const t = useT()
  const { active, back } = useSecurity()
  return (
    <section id={`security-${section}`} hidden={active !== section} aria-labelledby={titleId(section)}>
      <Card>
        <div className="flex items-center gap-2 px-4 pt-4 sm:px-6 sm:pt-5">
          <button
            type="button"
            onClick={back}
            aria-label={t("profile.rows.back")}
            className="ib-tap -ml-2 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-dim hover:bg-hover hover:text-ink focus-visible:outline-2 focus-visible:outline-action"
          >
            <ArrowLeft size={18} aria-hidden="true" />
          </button>
          <h2 id={titleId(section)} tabIndex={-1} className="text-xl font-semibold leading-tight text-ink outline-none">{title}</h2>
        </div>
        <div className="space-y-4 p-4 sm:px-6 sm:pb-6">
          {hint && <p className="text-sm text-dim">{hint}</p>}
          {children}
        </div>
      </Card>
    </section>
  )
}
