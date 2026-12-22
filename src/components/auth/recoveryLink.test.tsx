import { describe, expect, it, vi } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"
import { ConfirmFields, type ConfirmForm } from "@/components/profile/StepUpFields"

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }))

const form = { method: "totp", code: "", password: "", fieldError: null, setMethod: () => {}, updateCode: () => {}, updatePassword: () => {} } as unknown as ConfirmForm
const link = (el: React.ReactElement) => /<a href="([^"]*)"[^>]*>[^<]*Увійти за кодом відновлення<\/a>/.exec(renderToStaticMarkup(el))?.[1].replaceAll("&amp;", "&") ?? null

describe("the recovery code is offered where a second factor is asked for", () => {
  it("leads to the recovery page as a confirmation and keeps the way back", () => {
    expect(link(<ConfirmFields idPrefix="t" methods={["totp"]} form={form} hasPassword returnTo="https://admin.example.test/x" />))
      .toBe("/sign-in/recovery?reauth=1&return_to=https%3A%2F%2Fadmin.example.test%2Fx")
  })

  it("is there when this browser can use no factor at all", () => {
    expect(link(<ConfirmFields idPrefix="t" methods={[]} form={form} hasPassword />)).toBe("/sign-in/recovery?reauth=1")
  })

  it("is not offered with a password confirmation or to an account without a password", () => {
    expect(link(<ConfirmFields idPrefix="t" methods={["password"]} form={{ ...form, method: "password" } as ConfirmForm} hasPassword />)).toBeNull()
    expect(link(<ConfirmFields idPrefix="t" methods={["totp"]} form={form} hasPassword={false} />)).toBeNull()
  })
})
