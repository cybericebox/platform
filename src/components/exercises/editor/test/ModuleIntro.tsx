"use client"

import { AttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { CoverPicture, DrawnCover } from "@/components/exercises/NarrativeFields"
import { TaskRichTextView } from "@/components/exercises/TaskRichTextView"
import type { NarrativeDTO } from "@/api/exercises/versions"
import { richTextHasContent } from "@/lib/hintText"

/** The module's cover, story and files as the participant meets them; nothing when it has neither. */
export function ModuleIntro({ narrative, name }: { narrative: NarrativeDTO; name: string }) {
  const story = narrative.Story && richTextHasContent(narrative.Story) ? narrative.Story : null
  const files = narrative.Files ?? []
  if (!narrative.CoverFileID && !story && !files.length) return null
  return <div data-testid="module-intro" className="max-w-[820px] space-y-3 border-b border-border pb-6 [overflow-wrap:anywhere]">
    {narrative.CoverFileID ? <CoverPicture fileId={narrative.CoverFileID} /> : <DrawnCover name={name} />}
    {story && <TaskRichTextView value={story} />}
    {files.length > 0 && <ul className="space-y-1.5">{files.map((file) => <li key={file.FileID}><AttachmentDownload file={file} /></li>)}</ul>}
  </div>
}
