import { t } from "@/i18n/t"

const KNOWN = ["email", "google", "passkey"]

/** The word for a way to sign in. The server says "email" for a password; a method without a text reads neutrally. */
export function signInMethod(method: string): string {
  const key = method === "password" ? "email" : method
  return t(`admin.method.${KNOWN.includes(key) ? key : "other"}`)
}
