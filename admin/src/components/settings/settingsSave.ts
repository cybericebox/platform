"use client"

import { createContext } from "react"

/** What a card of a settings page tells the page about its unsaved changes. */
export type SettingsPart = { dirty: boolean; busy: boolean; canSave: boolean; save: () => void; cancel: () => void }

/** Set by the settings page: its head has the one "Save" for the cards. A card outside a page keeps its own buttons. */
export const SettingsSave = createContext<((id: string, part: SettingsPart | null) => void) | null>(null)
