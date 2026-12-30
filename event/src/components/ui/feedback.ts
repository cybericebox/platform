// The event's side of the shared answers (ui/src/feedback): what was saved is named by its key.
import {downloadedToast, savedToast as shared} from "@ui/feedback/saved";
import type {useT} from "@/i18n/useT";

/** A setting that saved itself: «Збережено: {what}», `what` a message key. */
export function savedToast(t: ReturnType<typeof useT>, what: string): void {
    shared(t, t(what));
}

export {downloadedToast};
