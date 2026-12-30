import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel"

/** The «?» beside a field name in the shared components: the panel's own field help. */
export function FieldHelp({text, title = ""}: {text: string; title?: string}) {
  return <ManageFieldHelp title={title} help={text} />
}
