import { describe, expect, it, vi } from "vitest"
import { getLang } from "@/lib/language"
import { switchLanguage } from "./switchLanguage"

// The other catalog cannot be downloaded (the site was updated meanwhile).
vi.mock("@/i18n/own", async () => ({ own: (await import("./catalog.uk")).default, loadOther: () => Promise.reject(new Error("ChunkLoadError")) }))

describe("switching when the other catalog is gone", () => {
  it("opens the page of that language, never another site", async () => {
    const assign = vi.fn()
    vi.stubGlobal("document", { cookie: "" })
    vi.stubGlobal("window", { location: { pathname: "/en//evil.com/", search: "?a=1", hash: "", origin: "https://id.example.test", assign } })
    await switchLanguage("en")
    expect(assign).toHaveBeenCalledWith("/en/evil.com/?a=1")
    expect(getLang()).toBe("uk")
    vi.unstubAllGlobals()
  })
})
