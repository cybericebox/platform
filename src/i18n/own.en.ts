// own.ts of the English build (next.config.ts).
import catalog from "./catalog.en"

export const own = catalog
export const loadOther = () => import("./catalog.uk").then((module) => module.default)
