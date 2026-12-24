// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"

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
  it("shows every block; a provider's video is a link to it, never a frame", () => {
    const view = render(<TheoryBlocks blocks={blocks} renderText={(doc) => <p>{(doc as { said: string }).said}</p>} />)
    expect(screen.getByText("ARP")).toBeTruthy()
    expect(screen.getByRole("img", { name: "Two hosts" }).getAttribute("src")).toContain("/i1/inline")
    expect(view.container.querySelector("video")?.getAttribute("src")).toContain("/v1/inline")
    expect(screen.getByText("capture.pcap")).toBeTruthy()
    expect(screen.getByText("An overview")).toBeTruthy()
    const link = screen.getByRole("link", { name: t("ed.d.theory.open", { provider: "YouTube" }) })
    expect(link.getAttribute("href")).toBe("https://www.youtube.com/watch?v=aaaaaaaaaaa")
    expect(link.getAttribute("target")).toBe("_blank")
    expect(link.getAttribute("rel")).toBe("noopener noreferrer")
    expect(view.container.querySelector("iframe")).toBeNull()
  })

  it("shows captions, the cover and the subtitles", () => {
    const view = render(<TheoryBlocks renderText={() => null} blocks={[
      { Type: "video", FileID: "v1", Caption: "Watch the flags", Poster: { FileID: "p1", Name: "p.png" }, Subtitles: { FileID: "s1", Name: "s.vtt" } },
      { Type: "embed", Provider: "vimeo", VideoID: "123456789", Poster: { FileID: "p2", Name: "q.png" }, Caption: "The talk" },
    ]} />)
    const video = view.container.querySelector("video")!
    expect(video.getAttribute("poster")).toContain("/p1/inline")
    expect(video.getAttribute("crossorigin")).toBe("use-credentials")
    // The film holds its place before the cover or the film's own size is known.
    expect(video.className).toContain("aspect-video")
    expect(video.querySelector("track")?.getAttribute("src")).toContain("/s1/inline")
    expect(view.container.querySelector("img")?.getAttribute("src")).toContain("/p2/inline")
    expect(screen.getByText("Watch the flags")).toBeTruthy()
    expect(screen.getByText("The talk")).toBeTruthy()
  })

  it("links a Vimeo video, and nothing for an id that is not the provider's", () => {
    render(<TheoryBlocks renderText={() => null} blocks={[
      { Type: "embed", Provider: "vimeo", VideoID: "123456789" },
      { Type: "embed", Provider: "youtube", VideoID: "x/../y" },
    ]} />)
    expect(screen.getAllByRole("link")).toHaveLength(1)
    expect(screen.getByRole("link").getAttribute("href")).toBe("https://vimeo.com/123456789")
  })
})
