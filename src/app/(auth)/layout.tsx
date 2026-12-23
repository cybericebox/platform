import { AuthFrame } from "@/components/auth/AuthFrame"

// Sign-in, sign-up and password recovery share one split layout: moving between them changes only the form.
export default function Layout({ children }: { children: React.ReactNode }) {
  return <AuthFrame>{children}</AuthFrame>
}
