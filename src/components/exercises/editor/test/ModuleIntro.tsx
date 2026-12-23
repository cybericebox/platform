"use client"

import { AttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { AutoCover } from "@/components/exercises/AutoCover"
import { CoverPicture } from "@/components/exercises/NarrativeFields"
import { TaskRichTextView } from "@/components/exercises/TaskRichTextView"
import type { DeployStatus } from "@/api/exercises/deploy"
import type { NarrativeDTO } from "@/api/exercises/versions"
import { richTextHasContent } from "@/lib/hintText"
import type { ExternalTarget } from "@/lib/placeholderResolve"
import { participantValues } from "./taskValues"

/** The module's cover, story and files as the participant meets them; nothing when it has neither. */
export function ModuleIntro({ narrative, name, status, labReady, openingKey, onOpenExternal }: {
  narrative: NarrativeDTO; name: string; status: DeployStatus; labReady: boolean; openingKey: string | null; onOpenExternal: (target: ExternalTarget, destination?: string) => void
}) {
  // The story reads its values like a task text does.
  const values = participantValues({ Placeholders: narrative.Placeholders ?? [] }, status, labReady)
  const story = narrative.Story && richTextHasContent(narrative.Story) ? narrative.Story : null
  const files = narrative.Files ?? []
  if (!narrative.CoverFileID && !story && !files.length) return null
  return <div data-testid="module-intro" className="max-w-[820px] space-y-3 border-b border-border pb-6 [overflow-wrap:anywhere]">
    {narrative.CoverFileID ? <CoverPicture fileId={narrative.CoverFileID} /> : <div className="w-full max-w-sm" data-testid="auto-cover"><AutoCover name={name} /></div>}
    {story && <TaskRichTextView value={story} variables={values.variables} links={values.links} external={values.external} openingKey={openingKey}
      onOpenExternal={(target, _key, destination) => onOpenExternal(target, destination)} />}
    {files.length > 0 && <ul className="space-y-1.5">{files.map((file) => <li key={file.FileID}><AttachmentDownload file={file} /></li>)}</ul>}
  </div>
}
