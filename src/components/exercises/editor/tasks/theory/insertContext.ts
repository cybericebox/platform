"use client"

import { createContext } from "react"
import type { ContentFormValues } from "@/lib/editor/content"
import type { Slot, UploadKind } from "./media"

export type Upload = { progress?: number; error?: string }

export type InsertApi = {
  /** The form path of the blocks: `Variants.0.Tasks.1.Content`. */
  base: string
  blocks: ContentFormValues[]
  disabled: boolean
  uploads: Record<string, Upload>
  /** Opens the file picker for an insert that is already in the text. */
  replace: (key: string, kind: UploadKind) => void
  /** Opens the file picker for the cover or the subtitles of an insert. */
  attach: (key: string, slot: Slot) => void
  /** The key of an insert that was just added by hand and takes the focus. */
  takeFocus: (key: string) => boolean
}

export const InsertContext = createContext<InsertApi | null>(null)
