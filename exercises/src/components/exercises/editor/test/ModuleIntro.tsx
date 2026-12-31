"use client"

import { useT } from "@/i18n/useT"
import { Button } from "@/components/ui/button"
import { AttachmentDownload } from "@/components/exercises/AttachmentDownload"
import { ModuleCover } from "@/components/exercises/ModuleCover"
import type { ModuleCoverData } from "@/lib/moduleCover"
import { CoverPicture } from "@/components/exercises/NarrativeFields"
import { TaskRichTextView } from "@/components/exercises/TaskRichTextView"
import type { DeployStatus } from "@/api/exercises/deploy"
import type { NarrativeDTO } from "@/api/exercises/versions"
import { richTextHasContent } from "@/lib/hintText"
import type { ExternalTarget } from "@/lib/placeholderResolve"
import type { TaskValues } from "@/lib/placeholderResolve"
import { participantValues } from "./taskValues"

/** Whether the module opens on an intro: it has a cover, a legend or files. */
export function hasIntro(narrative: NarrativeDTO | null | undefined): boolean {
  return Boolean(narrative?.CoverFileID || (narrative?.Story && richTextHasContent(narrative.Story)) || narrative?.Files?.length)
}

/** The first screen of a module, as the participant meets it on the event site: cover, legend, files, the way to the tasks. */
export function ModuleIntro({ narrative, name, drawn, status, labReady, openingKey, onStart, onOpenExternal, values: given, title }: {
  /** The screen's name where the page calls it otherwise. */
  title?: string
  /** The story's values when the page reads them its own way. */
  values?: TaskValues
  narrative: NarrativeDTO | null | undefined; name: string; drawn?: ModuleCoverData | null; status: DeployStatus; labReady: boolean; openingKey: string | null; onStart?: () => void; onOpenExternal: (target: ExternalTarget, destination?: string) => void
}) {
  // The story reads its values like a task text does.
  const t = useT()
  const values = given ?? participantValues({ Placeholders: narrative?.Placeholders ?? [] }, status, labReady)
  const story = narrative?.Story && richTextHasContent(narrative.Story) ? narrative.Story : null
  const files = narrative?.Files ?? []
  return <section data-testid="module-intro" aria-labelledby="module-intro-title" className="max-w-[820px] space-y-5 [overflow-wrap:anywhere]">
    <h2 id="module-intro-title" className="text-xl font-semibold text-foreground">{title ?? t("ed.d.intro.title")}</h2>
    {narrative?.CoverFileID ? <CoverPicture fileId={narrative.CoverFileID} /> : <div className="w-full max-w-sm" data-testid="auto-cover"><ModuleCover cover={drawn} title={name} /></div>}
    {story && <TaskRichTextView value={story} variables={values.variables} links={values.links} external={values.external} openingKey={openingKey}
      onOpenExternal={(target, _key, destination) => onOpenExternal(target, destination)} />}
    {files.length > 0 && <div className="space-y-2">
      <h3 className="text-sm font-semibold text-foreground">{t("ed.d.intro.files")}</h3>
      <ul className="space-y-1.5">{files.map((file) => <li key={file.FileID}><AttachmentDownload file={file} /></li>)}</ul>
    </div>}
    {onStart && <Button type="button" onClick={onStart}>{t("ed.d.intro.start")}</Button>}
  </section>
}
