// A right that needs a second factor sleeps until the person adds one. The api client calls needSecondFactor() on any
// answer SECOND_FACTOR_NEEDED; the dialog (components/auth/SecondFactorNeededDialog, mounted once) registers itself here.

let tell: (() => void) | null = null

export function registerSecondFactorNeeded(fn: () => void): () => void {
  tell = fn
  return () => { if (tell === fn) tell = null }
}

export const needSecondFactor = () => tell?.()
