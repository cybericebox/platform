// "Cookie settings" is always shown and the consent panel is mounted even without GA.
import { readFileSync } from "node:fs"
import path from "node:path"
import { renderToStaticMarkup } from "react-dom/server"
import { afterEach, describe, expect, it, vi } from "vitest"
import { CONSENT_OPEN_EVENT, interceptSettingsLink } from "@/lib/consent"
import { Analytics } from "./Analytics"
import { CookieSettingsLink } from "./CookieSettingsLink"

const src = (p: string) => readFileSync(path.resolve(import.meta.dirname, "..", p), "utf8")

afterEach(() => vi.unstubAllGlobals())

describe("cookie settings entry", () => {
  it("renders as a link to the cookie policy", () => {
    const html = renderToStaticMarkup(<CookieSettingsLink />)
    expect(html).toMatch(/^<a href="https:\/\/example\.test\/cookies"/)
    expect(html).toContain("cb-consent-link")
  })

  it("a click opens the panel and does not navigate", () => {
    const events: string[] = []
    vi.stubGlobal("window", { dispatchEvent: (e: Event) => events.push(e.type) })
    const e = { defaultPrevented: false, preventDefault() { this.defaultPrevented = true } }
    interceptSettingsLink(e)
    expect(e.defaultPrevented).toBe(true)
    expect(events).toEqual([CONSENT_OPEN_EVENT])
  })

  it("is not gated on GA anywhere it appears", () => {
    for (const f of ["components/auth/AuthLayout.tsx", "components/auth/AuthSidePanel.tsx", "components/profile/AccountMenu.tsx", "app/layout.tsx"]) {
      expect(src(f), f).not.toMatch(/GOOGLE_ANALYTICS_ID &&/)
    }
    const menu = src("../../ui/src/user-menus/AccountMenu.tsx")
    expect(menu).toMatch(/window\.setTimeout\(onCookies, 0\)[\s\S]*<a href=\{cookiesHref\}[\s\S]*nativeEvent\.preventDefault\(\)/)
    expect(src("components/profile/AccountMenu.tsx")).toContain("onCookies={openConsentSettings}")
  })

  it("without GA mounts only the consent panel, no gtag script", () => {
    const html = renderToStaticMarkup(<Analytics />)
    expect(html).not.toContain("googletagmanager")
  })

  it("the static HTML never carries gtag, even with an id: the id is the build placeholder there, the runtime value is known only in the browser", () => {
    expect(renderToStaticMarkup(<Analytics gaId="__NEXT_PUBLIC_GOOGLE_ANALYTICS_ID__" />)).not.toContain("googletagmanager")
  })
})
