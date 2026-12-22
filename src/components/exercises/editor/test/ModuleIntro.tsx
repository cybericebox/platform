"use client"

import { CoverPicture, DrawnCover } from "@/components/exercises/NarrativeFields"
import { TaskRichTextView } from "@/components/exercises/TaskRichTextView"
import type { NarrativeDTO } from "@/api/exercises/versions"
import { richTextHasContent } from "@/lib/hintText"

/** The module's cover and story as the participant meets them; nothing when it has neither. */
export function ModuleIntro({ narrative, name }: { narrative: NarrativeDTO; name: string }) {
  const story = narrative.Story && richTextHasContent(narrative.Story) ? narrative.Story : null
  if (!narrative.CoverFileID && !story) return null
  return <div data-testid="module-intro" className="max-w-[820px] space-y-3 border-b border-border pb-6 [overflow-wrap:anywhere]">
    {narrative.CoverFileID ? <CoverPicture fileId={narrative.CoverFileID} /> : <DrawnCover name={name} />}
    {story && <TaskRichTextView value={story} />}
  </div>
}
