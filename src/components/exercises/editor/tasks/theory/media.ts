/** What the server takes as a picture or a film of a theory task (it looks at the content, not the name). */
export const MEDIA = {
  image: { accept: ["image/png", "image/jpeg", "image/webp"], max: 5 * 1024 * 1024 },
  video: { accept: ["video/mp4", "video/webm"], max: 50 * 1024 * 1024 },
  subtitles: { accept: [".vtt", "text/vtt"], max: 1024 * 1024 },
} as const

/** The files a film or a video link carries beside its own. */
export type Slot = "Poster" | "Subtitles"

export type UploadKind = "image" | "video" | "file"

/** The insert a dropped or pasted file becomes. */
export function kindOfFile(file: File): UploadKind {
  if ((MEDIA.image.accept as readonly string[]).includes(file.type)) return "image"
  if ((MEDIA.video.accept as readonly string[]).includes(file.type)) return "video"
  return "file"
}
