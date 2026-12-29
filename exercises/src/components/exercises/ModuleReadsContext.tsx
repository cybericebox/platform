"use client"

import { createContext } from "react"

/**
 * The reads of a module page that the backend refuses to some who may open it, so nothing asks for them: the flag policy
 * belongs to who edits the module, and so does what a stand runs (scripts, files, commands, variable values,
 * state checks: the server sends them empty to everyone else, so no block stands for them); the statistics of its variants to who may see where it is used.
 */
export const ModuleReadsContext = createContext({ flagPolicy: true, variantStats: true, standContent: true })
