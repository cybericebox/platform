// The event site's error texts: the shared set of every site (ui/errors) with the site's words over it («module.*», shared
// with the catalogue, and messages/errors.override.*). The sets are keyed by full code, this site by detail code
// (objectCode*100 + detailCode = code % 10000, see errorDetailCode).
import en from "../../../ui/errors/en.json";
import moduleEn from "../../../ui/errors/module.en.json";
import moduleUk from "../../../ui/errors/module.uk.json";
import uk from "../../../ui/errors/uk.json";
import ownEn from "../../messages/errors.override.en.json";
import ownUk from "../../messages/errors.override.uk.json";

const byDetailCode = (texts: Record<string, string>): Record<string, string> =>
    Object.fromEntries(Object.entries(texts).map(([code, text]) => [String(Number(code) % 10_000), text]));

export const errorsEn = byDetailCode({...en, ...moduleEn, ...ownEn});
export const errorsUk = byDetailCode({...uk, ...moduleUk, ...ownUk});
