"use client"

import { useT } from "@/i18n/useT"
import type { ReactNode } from "react"
import { ExternalLink } from "lucide-react"

import { exerciseInlineURL } from "@/api/exercises/files"
import type { ContentDTO, EmbedProvider } from "@/api/exercises/model"
import { AttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { Button } from "@/components/ui/button"

// The link is built here from the provider and the id, never taken from the data. The catalog's policy frames no
// video host, so the trial run links to the video instead of embedding it as the event site does.
const PROVIDERS: Record<EmbedProvider, { name: string; id: RegExp; href: (id: string) => string }> = {
  youtube: { name: "YouTube", id: /^[A-Za-z0-9_-]{11}$/, href: (id) => `https://www.youtube.com/watch?v=${id}` },
  vimeo: { name: "Vimeo", id: /^[0-9]{6,12}$/, href: (id) => `https://vimeo.com/${id}` },
}

/** A provider's video: what it is and where it opens, in a new tab. Nothing is loaded from the provider here. */
function Embed({ block }: { block: ContentDTO }) {
  const t = useT()
  const provider = block.Provider ? PROVIDERS[block.Provider] : null
  if (!provider || !block.VideoID || !provider.id.test(block.VideoID)) return null
  return <Captioned title={null} caption={block.Caption}>
    <div className="overflow-hidden rounded-md border border-border bg-muted/30">
    {block.Poster && (
      // eslint-disable-next-line @next/next/no-img-element -- a stored file of the API, not a static asset.
      <img src={exerciseInlineURL(block.Poster.FileID)} alt="" className="aspect-video w-full object-cover" />
    )}
    <div className="flex flex-wrap items-center justify-between gap-3 p-4">
    <div className="min-w-0">
      <p className="text-sm font-medium text-foreground [overflow-wrap:anywhere]">{block.Title || t("ed.d.theory.video")}</p>
      <p className="text-xs text-muted-foreground">{provider.name}</p>
    </div>
    <Button asChild variant="outline">
      <a href={provider.href(block.VideoID)} target="_blank" rel="noopener noreferrer"><ExternalLink aria-hidden="true" size={16} />{t("ed.d.theory.open", { provider: provider.name })}</a>
    </Button>
    </div>
    </div>
  </Captioned>
}

/** The block with its title and caption under it; a bare block when it has neither. */
function Captioned({ title, caption, children }: { title: string | null | undefined; caption: string | undefined; children: ReactNode }) {
  if (!title && !caption) return <div>{children}</div>
  return <figure className="space-y-1.5">
    {children}
    <figcaption className="space-y-0.5 text-sm [overflow-wrap:anywhere]">
      {title && <p className="font-medium text-foreground">{title}</p>}
      {caption && <p className="text-muted-foreground">{caption}</p>}
    </figcaption>
  </figure>
}

/** The blocks of a theory task, in their order, as the participant reads them. */
export function TheoryBlocks({ blocks, renderText }: { blocks: ContentDTO[]; renderText: (doc: unknown) => ReactNode }) {
  const t = useT()
  return <div className="space-y-4">
    {blocks.map((block, index) => {
      if (block.Type === "text") return <div key={index} className="[overflow-wrap:anywhere]">{renderText(block.Doc)}</div>
      if (block.Type === "embed") return <Embed key={index} block={block} />
      if (!block.FileID) return null
      // The file route needs the session cookie, so a plain element loads it (not the image optimizer).
      if (block.Type === "image") return <Captioned key={index} title={null} caption={block.Caption}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={exerciseInlineURL(block.FileID)} alt={block.Alt ?? ""} className="max-w-full rounded-md border border-border" />
      </Captioned>
      if (block.Type === "video") return <Captioned key={index} title={block.Title} caption={block.Caption}>
        {/* A track of another origin is read only by a film asked for with the session. */}
        <video src={exerciseInlineURL(block.FileID)} controls preload="metadata" crossOrigin={block.Subtitles ? "use-credentials" : undefined}
          poster={block.Poster ? exerciseInlineURL(block.Poster.FileID) : undefined} aria-label={block.Title || t("ed.d.theory.video")} className="aspect-video w-full rounded-md border border-border bg-black object-contain">
          {block.Subtitles && <track kind="captions" srcLang="uk" label={t("ed.b.insert.subtitles")} src={exerciseInlineURL(block.Subtitles.FileID)} />}
        </video>
      </Captioned>
      return <AttachmentDownload key={index} file={{ FileID: block.FileID, Name: block.Name ?? "" }} size={block.Size} />
    })}
  </div>
}
