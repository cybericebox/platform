// Every bin and every X that removes a saved thing uses the one danger class of the Button.
import { readFileSync } from "node:fs"
import { join } from "node:path"
import { describe, expect, it } from "vitest"
import { buttonVariants, dangerIconClass } from "./button"

const src = (file: string) => readFileSync(join(import.meta.dirname, "..", file), "utf8")

describe("danger icon buttons", () => {
  it("turn red on hover and keyboard focus, over the hover of their variant", () => {
    const classes = buttonVariants({ variant: "ghost", size: "icon", className: dangerIconClass })
    for (const name of ["hover:bg-[var(--ib-danger-bg)]", "hover:text-[var(--ib-danger)]", "focus-visible:bg-[var(--ib-danger-bg)]", "focus-visible:text-[var(--ib-danger)]"]) {
      expect(classes).toContain(name)
    }
  })

  it.each([
    "errors/ErrorNotifySettings.tsx",
    "notifications/banners/BannersAdmin.tsx",
    "notifications/editor/BlockEditor.tsx",
    "resources/TimelineTab.tsx",
    "settings/MailProvidersCard.tsx",
    "settings/PreviewDefaultsEditor.tsx",
  ])("%s uses the class", (file) => {
    expect(src(file)).toMatch(/dangerIconClass[)}]/)
  })
})
