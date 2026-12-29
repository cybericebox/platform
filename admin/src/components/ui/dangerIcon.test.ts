// Every bin and every X that removes a saved thing uses the one danger class of the Button.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { buttonVariants, dangerIconClass } from "./button"

const src = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8")

describe("danger icon buttons", () => {
  it("turn red on hover and keyboard focus, over the hover of their variant", () => {
    expect(buttonVariants({ variant: "ghost", size: "icon", className: dangerIconClass })).toContain("ib-btn--danger-icon")
    expect(src("../../../ui/src/button/button.css")).toContain('.ib-btn--danger-icon.ib-btn--danger-icon:is(:hover,:focus-visible):not(:disabled,[aria-disabled="true"]){background:var(--ib-danger-bg)!important;color:var(--ib-danger)!important}')
  })

  it.each([
    "errors/ErrorNotifySettings.tsx",
    "../../../ui/src/notifications/banners/BannersPage.tsx",
    "../../../ui/src/templates/editor/BlockEditor.tsx",
    "resources/TimelineTab.tsx",
    "settings/MailProvidersCard.tsx",
  ])("%s uses the class", (file) => {
    expect(src(file)).toMatch(/dangerIconClass[)}]/)
  })
})
