import base from "../../messages/en.json"
// The editor's messages live in one file per package (prefix ed.<package>.), so parallel work never edits one big
// file: shell and ui (foundation), a (general, variants, wizard), b (tasks), c (infrastructure), d (test lab).
import shellPart from "../../messages/editor/shell.en.json"
import uiPart from "../../messages/editor/ui.en.json"
import aPart from "../../messages/editor/a.en.json"
import bPart from "../../messages/editor/b.en.json"
import cPart from "../../messages/editor/c.en.json"
import dPart from "../../messages/editor/d.en.json"
import shared from "../../../ui/messages/en.json"
import common from "../../../ui/messages/common.en.json"
import type { Catalog } from "./types"

// The English error texts are the base of every language (apiError); English adds no overrides of its own.
const catalog: Catalog = { messages: { ...common, ...shared, ...base, ...shellPart, ...uiPart, ...aPart, ...bPart, ...cPart, ...dPart }, errors: {} }
export default catalog
