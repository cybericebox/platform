// @vitest-environment jsdom
import { readFileSync } from "node:fs"
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, fireEvent, render, screen } from "@testing-library/react"

import type { ContentDTO } from "@/api/exercises/model"
import { t } from "@/i18n/t"
import { TheoryBlocks } from "./TheoryBlocks"

vi.mock("@/components/exercises/AttachmentDownload", () => ({ AttachmentDownload: ({ file }: { file: { Name: string } }) => <span>{file.Name}</span> }))
afterEach(cleanup)

const blocks: ContentDTO[] = [
  { Type: "text", Doc: { said: "ARP" } },
  { Type: "image", FileID: "i1", Alt: "Two hosts" },
  { Type: "video", FileID: "v1", Title: "A request" },
  { Type: "embed", Provider: "youtube", VideoID: "aaaaaaaaaaa", Title: "An overview" },
  { Type: "file", FileID: "f1", Name: "capture.pcap" },
]

describe("theory in the trial run", () => {
  it("shows every block; a provider's video loads only when asked for", () => {
    const view = render(<TheoryBlocks blocks={blocks} renderText={(doc) => <p>{(doc as { said: string }).said}</p>} />)
    expect(screen.getByText("ARP")).toBeTruthy()
    expect(screen.getByRole("img", { name: "Two hosts" }).getAttribute("src")).toContain("/i1/inline")
    expect(view.container.querySelector("video")?.getAttribute("src")).toContain("/v1/inline")
    expect(screen.getByText("capture.pcap")).toBeTruthy()
    expect(view.container.querySelector("iframe")).toBeNull()
    fireEvent.click(screen.getByRole("button", { name: t("ed.d.theory.show", { provider: "YouTube" }) }))
    expect(view.container.querySelector("iframe")?.getAttribute("src")).toBe("https://www.youtube-nocookie.com/embed/aaaaaaaaaaa")
  })

  it("is allowed to frame exactly the two providers", () => {
    for (const file of ["deploy/csp.sh", "next.config.ts"]) {
      const text = readFileSync(file, "utf8")
      expect(text).toContain("https://www.youtube-nocookie.com https://player.vimeo.com")
    }
  })
})
