// The address typed on one entry page is already there on the next one (sign-in, sign-up, password recovery).
// Kept in memory only: a sign-in, a sign-out or a reload forgets it.
let typed = ""

export const typedEmail = () => typed

export function keepTypedEmail(email: string): void {
  typed = email
}
