import messages from "../../messages/en.json"
import shared from "../../../ui/messages/en.json"
import common from "../../../ui/messages/common.en.json"
import type { Catalog } from "./types"

// The English error texts are the base of every language (apiError); English adds no overrides of its own.
const catalog: Catalog = { messages: { ...common, ...shared, ...messages }, errors: {} }
export default catalog