import errors from "../../../ui/errors/uk.json"
import messages from "../../messages/uk.json"
import common from "../../../ui/messages/common.uk.json"
import type { Catalog } from "./types"

const catalog: Catalog = { messages: { ...common, ...messages }, errors }
export default catalog
