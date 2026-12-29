// Every action answers (root AGENTS.md, «Feedback»): the answers that every site gives the same way. `t` is the
// site's translate function; the words are in ui/messages (ui.saved.*).
import { toast } from "@host/components/ui/toast"

type Translate = (key: string, vars?: Record<string, string | number>) => string

/** A setting that saved itself: «Збережено: {what}», `what` already in words. One toast, updated by quick changes. */
export function savedToast(t: Translate, what: string): void {
  toast.success(t("ui.saved.what", { what }), { id: "saved" })
}

/** A file made and handed to the browser. */
export function downloadedToast(t: Translate): void {
  toast.success(t("ui.saved.file"), { id: "downloaded" })
}
