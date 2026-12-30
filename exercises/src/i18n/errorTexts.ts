// The catalogue's error texts: the shared set of every site (ui/errors) with the catalogue's words over it. A module is
// called so here («module.*», shared with the event site), and messages/errors.override.* holds what only this site says.
import en from "../../../ui/errors/en.json"
import moduleEn from "../../../ui/errors/module.en.json"
import moduleUk from "../../../ui/errors/module.uk.json"
import uk from "../../../ui/errors/uk.json"
import ownEn from "../../messages/errors.override.en.json"
import ownUk from "../../messages/errors.override.uk.json"

export const errorsEn: Record<string, string> = { ...en, ...moduleEn, ...ownEn }
export const errorsUk: Record<string, string> = { ...uk, ...moduleUk, ...ownUk }
