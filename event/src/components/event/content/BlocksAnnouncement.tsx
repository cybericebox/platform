import { useT } from "@/i18n/useT"

// Tells a screen reader that blocks have appeared, without moving the focus.
export function BlocksAnnouncement({announced}: {announced: boolean}) {
    const t = useT()
    return <p className="ib-visually-hidden" role="status" aria-live="polite">{announced ? t("content.blocks.added") : ""}</p>;
}
