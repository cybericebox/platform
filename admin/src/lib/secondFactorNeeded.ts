// A right that needs a second factor sleeps until the person adds one. The api client calls needSecondFactor() on any
// answer SECOND_FACTOR_NEEDED; the dialog (components/auth/SecondFactorNeededDialog, mounted once) registers itself here.

/** SECOND_FACTOR_NEEDED (HTTP 403): the person holds the right, but it sleeps until they add a second factor. */
export const SECOND_FACTOR_NEEDED = 63817

let tell: (() => void) | null = null

export function registerSecondFactorNeeded(fn: () => void): () => void {
  tell = fn
  return () => { if (tell === fn) tell = null }
}

export const needSecondFactor = () => tell?.()

/** Opens the security of the account on ID, where a second factor is added. */
export const openSecurity = (id: string) => { window.open(`${id}/profile/?tab=security`, "_blank", "noopener") }
