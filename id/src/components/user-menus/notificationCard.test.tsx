import { readFileSync } from "node:fs"
import { describe, expect, it } from "vitest"
import { renderToStaticMarkup } from "react-dom/server"

import { NotificationMessageCard, notificationAccent } from "@ui/user-menus/NotificationCard"
import { inlineLinkClass } from "@/components/auth/parts"
import { Alert } from "@/components/ui/alert"

const src = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8")

describe("notification card", () => {
  it("tones are theme tokens, not hex constants", () => {
    for (const tone of ["neutral", "info", "success", "warning", "danger"]) {
      expect(notificationAccent(tone)).toMatch(/^var\(--ib-/)
    }
  })

  it("marks unread by the bold title and a screen-reader word, with no dot and no icon tile", () => {
    const html = renderToStaticMarkup(<NotificationMessageCard title="Тема" unread />)
    expect(html).toContain("is-unread")
    expect(html).toContain("ib-head-sr")
    expect(html).not.toContain("rounded-full")
    expect(html).not.toContain("color-mix")
  })

  it("a resolved row is not faded by opacity", () => {
    expect(src("../../../../ui/src/user-menus/user-menus.css")).not.toMatch(/is-resolved[^}]*opacity/)
  })
})

describe("pop-in", () => {
  it("does not nest a status role in the live region and never auto-dismisses an action", () => {
    const popIn = src("../../../../ui/src/user-menus/NotificationPopIn.tsx")
    expect(popIn).not.toContain('role="status"')
    expect(popIn).toContain("const duration = action ? 0 :")
    expect(popIn).toContain("onTouchStart")
  })

  it("row actions stay above the stretched card link", () => {
    expect(src("../../../../ui/src/user-menus/user-menus.css")).toContain(".ib-head .ib-head-card__actions>button{position:relative;z-index:1}")
  })
})

describe("links in text and busy states", () => {
  it("inline links are underlined at rest", () => {
    expect(inlineLinkClass).toContain("underline")
    expect(inlineLinkClass).not.toContain("no-underline")
  })

  it("the email change button shows the crest busy state, not 'Loading'", () => {
    const account = src("../profile/EmailCard.tsx")
    expect(account).not.toContain("common.loading")
    expect(account).toContain("busy={isSubmitting}")
  })

  it("sign-in uses the busy button", () => {
    expect(src("../auth/SignInScreen.tsx")).toContain("busy={isSubmitting}")
    expect(src("../auth/SignInScreen.tsx")).not.toContain("signIn.inProgress")
  })
})

describe("alert roles", () => {
  it("errors interrupt, neutral and success wait", () => {
    expect(renderToStaticMarkup(<Alert variant="destructive" />)).toContain('role="alert"')
    expect(renderToStaticMarkup(<Alert />)).toContain('role="status"')
    expect(renderToStaticMarkup(<Alert variant="success" />)).toContain('role="status"')
  })
})

describe("profile", () => {
  it("renders each section once and keeps the section in the URL", () => {
    const screen = src("../profile/ProfileScreen.tsx")
    expect(screen).not.toContain("hidden gap-6 md:flex")
    expect(screen).not.toContain("md:hidden")
    expect(screen).toContain('role="tablist"')
    expect(screen).toContain('next.set("tab", key)')
  })
})
