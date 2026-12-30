"use client";

import { useT } from "@/i18n/useT"
import {unavailableReasonText, type UnavailableImage} from "@/api/manageImages";
import { tRich } from "@/i18n/t";

// The images of a set that cannot start, each with its reason. Renders nothing when all can. An image that needs a
// registry key has one way out, the module editor, offered when the person can edit this module (editURL).
export function ImageUnavailableNotice({items, editURL}: {items: UnavailableImage[]; editURL: string | null}) {
    const t = useT()
    if (items.length === 0) return null;
    return <div className="event-exercise-set__warning event-exercise-set__images" role="status">
        <span><strong>{t("manage.images.unavailable")}</strong></span>
        <ul>{items.map(item => <li key={item.Image}>{tRich("manage.images.unavailableItem", {image: <code>{item.Image}</code>, reason: unavailableReasonText(item.Reason)})}</li>)}</ul>
        {editURL && items.some(item => item.Reason === "needs_key") && <a className="ib-btn ib-btn--sm" href={editURL}>{t("manage.images.uploadArchive")}</a>}
    </div>;
}
