// A site banner as both panels keep it, and what a panel gives the shared page (the platform's sites, or one event's).
import type { ReactNode } from "react"

export type BannerLevel = "info" | "warning" | "critical"
export type BannerTargetMode = "all" | "selected"
export type BannerTargetSite = "main" | "id" | "admin" | "exercises" | "event"
export type BannerAudience = "everyone" | "signed_in" | "participants"

export const BANNER_TEXT_MAX = 280
export const BANNER_LABEL_MAX = 60

export type BannerInput = {
  TargetMode?: BannerTargetMode
  TargetSites?: BannerTargetSite[]
  TargetEventIDs?: string[]
  Text: string
  LinkURL: string
  LinkLabel: string
  Level: BannerLevel
  ActiveFrom: string | null
  ActiveTo: string | null
  Dismissible: boolean
  Audience: BannerAudience
  IsActive: boolean
}

export type Banner = BannerInput & { ID: string }

// The field of the form a refusal of the server belongs to.
export type BannerField = "text" | "linkLabel" | "linkURL" | "to" | "targetMode"

export type BannerSource = {
  // The saved table view, and the object it belongs to.
  table: string
  scope?: string
  canWrite: boolean
  // How the panel writes a moment; the browser's own where it has no rule.
  date?: (iso: string) => string
  // The page stands in a panel without page titles: the classes of its frame.
  frame?: string
  // The panel has its own name line: it puts the page's name and action there.
  lineAction?: (action: ReactNode) => ReactNode
  list: () => Promise<Banner[]>
  create: (input: BannerInput) => Promise<Banner>
  update: (id: string, input: BannerInput) => Promise<Banner>
  remove: (id: string) => Promise<unknown>
  audiences: BannerAudience[]
  errorField: (error: unknown) => BannerField | undefined
  failure: (error: unknown) => string
  // The banner as the site draws it.
  preview: (banner: Pick<Banner, "Text" | "LinkURL" | "LinkLabel" | "Level" | "Dismissible">) => ReactNode
  // Present where a banner chooses its sites and events.
  eventPicker?: (value: string[], onChange: (value: string[]) => void) => ReactNode
  texts: { title: string; scopeHint: string; deleteBody: string }
}
