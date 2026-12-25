// A right that needs a second factor sleeps until the person adds one. manageApiError calls needSecondFactor() on the
// answer SECOND_FACTOR_NEEDED; the dialog (components/event/SecondFactorNeededDialog, mounted once) registers itself here.
// On the event site the rights that sleep are actions (staff, exports, secrets), so no page reads into it.

/** SECOND_FACTOR_NEEDED (HTTP 403; full code 63817, the detail code, as the API errors carry it, is 3817). */
export const SECOND_FACTOR_NEEDED = 3817;

let tell: (() => void) | null = null;

export function registerSecondFactorNeeded(fn: () => void): () => void {
    tell = fn;
    return () => {if (tell === fn) tell = null;};
}

export const needSecondFactor = () => tell?.();

/** Opens the security of the account on ID, where a second factor is added. */
export const openSecurity = (id: string) => {window.open(`${id}/profile/?tab=security`, "_blank", "noopener");};
