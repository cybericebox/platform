"use client"

import { useState, type ReactNode } from "react"
import { Play } from "lucide-react"

import { exerciseInlineURL } from "@/api/exercises/files"
import type { ContentDTO, EmbedProvider } from "@/api/exercises/model"
import { AttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { Button } from "@/components/ui/button"
import { t } from "@/i18n/t"

// The frame address is built here from the provider and the id, never taken from the data (the event site does the
// same). Both hosts are in frame-src (deploy/csp.sh, next.config.ts).
const PROVIDERS: Record<EmbedProvider, { name: string; id: RegExp; src: (id: string) => string }> = {
  youtube: { name: "YouTube", id: /^[A-Za-z0-9_-]{11}$/, src: (id) => `https://www.youtube-nocookie.com/embed/${id}` },
  vimeo: { name: "Vimeo", id: /^[0-9]{6,12}$/, src: (id) => `https://player.vimeo.com/video/${id}?dnt=1` },
}

/** A video of a provider loads only when asked for: the provider sees the visitor from that moment. */
function Embed({ block }: { block: ContentDTO }) {
  const [loaded, setLoaded] = useState(false)
  const provider = block.Provider ? PROVIDERS[block.Provider] : null
  if (!provider || !block.VideoID || !provider.id.test(block.VideoID)) return null
  const title = block.Title || t("ed.d.theory.video")
  return <figure className="space-y-1.5">
    {loaded
      ? <iframe className="aspect-video w-full rounded-md border border-border" src={provider.src(block.VideoID)} title={title} allow="fullscreen; picture-in-picture" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" />
      : <div className="flex aspect-video w-full flex-col items-center justify-center gap-2 rounded-md border border-border bg-muted/30 p-4 text-center">
        <Button type="button" variant="outline" onClick={() => setLoaded(true)}><Play aria-hidden="true" size={16} />{t("ed.d.theory.show", { provider: provider.name })}</Button>
        <p className="text-xs text-muted-foreground">{t("ed.d.theory.consent", { provider: provider.name })}</p>
      </div>}
    {block.Title && <figcaption className="text-sm text-muted-foreground">{block.Title}</figcaption>}
  </figure>
}

/** The blocks of a theory task, in their order, as the participant reads them. */
export function TheoryBlocks({ blocks, renderText }: { blocks: ContentDTO[]; renderText: (doc: unknown) => ReactNode }) {
  return <div className="space-y-4">
    {blocks.map((block, index) => {
      if (block.Type === "text") return <div key={index} className="[overflow-wrap:anywhere]">{renderText(block.Doc)}</div>
      if (block.Type === "embed") return <Embed key={index} block={block} />
      if (!block.FileID) return null
      // The file route needs the session cookie, so a plain element loads it (not the image optimizer).
      // eslint-disable-next-line @next/next/no-img-element
      if (block.Type === "image") return <img key={index} src={exerciseInlineURL(block.FileID)} alt={block.Alt ?? ""} className="max-w-full rounded-md border border-border" />
      if (block.Type === "video") return <figure key={index} className="space-y-1.5">
        <video src={exerciseInlineURL(block.FileID)} controls preload="metadata" aria-label={block.Title || t("ed.d.theory.video")} className="w-full rounded-md border border-border" />
        {block.Title && <figcaption className="text-sm text-muted-foreground">{block.Title}</figcaption>}
      </figure>
      return <AttachmentDownload key={index} file={{ FileID: block.FileID, Name: block.Name ?? "" }} />
    })}
  </div>
}
