/**
 * content.ts — the blocks of a theory task in the form, and the link of an embedded video. The wire names a provider and a
 * video id, never an address: the author pastes a link and the editor takes the two from it.
 */
import { z } from "zod"
import type { ContentDTO, ContentFileDTO, ContentType, EmbedProvider } from "@/api/exercises/model"

export type ContentFormValues = {
  /** Form-only identity of the block; never sent. */
  Key: string
  Type: ContentType
  Doc: Record<string, unknown> | null
  FileID: string
  Name: string
  Alt: string
  Title: string
  /** embed: the link as typed. */
  Url: string
  Caption: string
  Poster: ContentFileDTO | null
  Subtitles: ContentFileDTO | null
  /** The size of the file of a file block; never sent. */
  Size?: number
}

const fileRefSchema = z.object({ FileID: z.string(), Name: z.string() }).nullable()

export const contentSchema = z.object({
  Key: z.string(),
  Type: z.enum(["text", "image", "video", "embed", "file"]),
  Doc: z.custom<Record<string, unknown> | null>((value) => value === null || (typeof value === "object" && !Array.isArray(value))),
  FileID: z.string(),
  Name: z.string(),
  Alt: z.string(),
  Title: z.string(),
  Url: z.string(),
  Caption: z.string(),
  Poster: fileRefSchema,
  Subtitles: fileRefSchema,
  Size: z.number().optional(),
})

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const VIMEO_ID = /^\d{6,12}$/

/** The provider and video of a pasted link, or null when it is not a video of a known provider. */
export function parseVideoLink(link: string): { Provider: EmbedProvider; VideoID: string } | null {
  const match = /^(?:https?:\/\/)?(?:www\.|m\.)?([a-z0-9.-]+)(\/[^?#]*)?(\?[^#]*)?/i.exec(link.trim())
  if (!match) return null
  const host = match[1].toLowerCase()
  const parts = (match[2] ?? "").split("/").filter(Boolean)
  const of = (Provider: EmbedProvider, id: string | undefined, shape: RegExp) => (id && shape.test(id) ? { Provider, VideoID: id } : null)
  if (host === "youtu.be") return of("youtube", parts[0], YOUTUBE_ID)
  if (host === "youtube.com" || host === "youtube-nocookie.com") {
    if (parts[0] === "watch") return of("youtube", /[?&]v=([^&]+)/.exec(match[3] ?? "")?.[1], YOUTUBE_ID)
    if (parts[0] === "embed" || parts[0] === "shorts" || parts[0] === "live") return of("youtube", parts[1], YOUTUBE_ID)
    return null
  }
  if (host === "vimeo.com") return of("vimeo", parts[0], VIMEO_ID)
  if (host === "player.vimeo.com") return of("vimeo", parts[1], VIMEO_ID)
  return null
}

export const videoLink = (provider: EmbedProvider, id: string) => (provider === "vimeo" ? `https://vimeo.com/${id}` : `https://www.youtube.com/watch?v=${id}`)

export function emptyBlock(type: ContentType): ContentFormValues {
  return { Key: crypto.randomUUID(), Type: type, Doc: null, FileID: "", Name: "", Alt: "", Title: "", Url: "", Caption: "", Poster: null, Subtitles: null }
}

export function contentToForm(dto: ContentDTO, index: number): ContentFormValues {
  return {
    Key: `block_${index}`, Type: dto.Type, Doc: dto.Doc ?? null, FileID: dto.FileID ?? "", Name: dto.Name ?? "", Alt: dto.Alt ?? "", Title: dto.Title ?? "",
    Url: dto.Provider && dto.VideoID ? videoLink(dto.Provider, dto.VideoID) : "",
    Caption: dto.Caption ?? "", Poster: dto.Poster ?? null, Subtitles: dto.Subtitles ?? null, ...(dto.Size === undefined ? {} : { Size: dto.Size }),
  }
}

/** Only the fields of the block's own type go back. */
export function contentToDTO(block: ContentFormValues): ContentDTO {
  const some = <K extends "FileID" | "Name" | "Alt" | "Title" | "Caption">(key: K, value: string) => (value ? ({ [key]: value } as Pick<ContentDTO, K>) : {})
  const file = <K extends "Poster" | "Subtitles">(key: K, value: ContentFileDTO | null) => (value ? ({ [key]: { FileID: value.FileID, Name: value.Name } } as Pick<ContentDTO, K>) : {})
  switch (block.Type) {
    case "text": return { Type: "text", ...(block.Doc ? { Doc: block.Doc } : {}) }
    case "image": return { Type: "image", ...some("FileID", block.FileID), ...some("Name", block.Name), ...some("Alt", block.Alt), ...some("Caption", block.Caption) }
    case "video": return { Type: "video", ...some("FileID", block.FileID), ...some("Name", block.Name), ...some("Title", block.Title), ...some("Caption", block.Caption), ...file("Poster", block.Poster), ...file("Subtitles", block.Subtitles) }
    case "file": return { Type: "file", ...some("FileID", block.FileID), ...some("Name", block.Name) }
    default: return { Type: "embed", ...(parseVideoLink(block.Url) ?? {}), ...some("Title", block.Title), ...some("Caption", block.Caption), ...file("Poster", block.Poster) }
  }
}
