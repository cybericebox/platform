import type { Metadata } from "next"
import { ToSignIn } from "@/components/auth/ToSignIn"
import { t } from "@/i18n/t"

export const metadata: Metadata = { title: t("signIn.title") }

// The recovery code is now asked on the second step of the sign-in; old links land on the sign-in page.
export default function RecoverySignInPage() {
  return <ToSignIn />
}
