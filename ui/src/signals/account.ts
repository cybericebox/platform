// The signals of the account on a platform site (admin, ID, catalogue): its header pulse.
import {signalsFor, type Signals} from "./client";

export {signalsSignedOut} from "./client";

export const accountSignals = (apiOrigin: string, site: string): Signals | null =>
    apiOrigin ? signalsFor("account", names => `${apiOrigin}/api/signals/live?site=${site}&want=${names.join(",")}`) : null;
