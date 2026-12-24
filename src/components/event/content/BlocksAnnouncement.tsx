import {t} from "@/i18n/t";

// Tells a screen reader that blocks have appeared, without moving the focus.
export function BlocksAnnouncement({announced}: {announced: boolean}) {
    return <p className="ib-visually-hidden" role="status" aria-live="polite">{announced ? t("content.blocks.added") : ""}</p>;
}
