import errors from "../../messages/errors.uk.json"
import base from "../../messages/uk.json"
// The editor's messages live in one file per package (prefix ed.<package>.), so parallel work never edits one big
// file: shell and ui (foundation), a (general, variants, wizard), b (tasks), c (infrastructure), d (test lab).
import shellPart from "../../messages/editor/shell.uk.json"
import uiPart from "../../messages/editor/ui.uk.json"
import aPart from "../../messages/editor/a.uk.json"
import bPart from "../../messages/editor/b.uk.json"
import cPart from "../../messages/editor/c.uk.json"
import dPart from "../../messages/editor/d.uk.json"
import type { Catalog } from "./types"

const catalog: Catalog = { messages: { ...base, ...shellPart, ...uiPart, ...aPart, ...bPart, ...cPart, ...dPart }, errors }
export default catalog
