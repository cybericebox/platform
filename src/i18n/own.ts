// The catalog this build starts with, and the other one as a chunk of its own, fetched only for a switch. The English
// build resolves this module to own.en.ts (next.config.ts), so neither export carries the other language up front.
import catalog from "./catalog.uk"

export const own = catalog
export const loadOther = () => import("./catalog.en").then((module) => module.default)
