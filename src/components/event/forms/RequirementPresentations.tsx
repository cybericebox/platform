"use client";

import {useState} from "react";
import {usePathname} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import {getPendingEventForms, type PendingEventForm} from "@/api/participantEventForms";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {DialogModal} from "@/components/event/DialogModal";
import {SiteBanner} from "@/components/event/SiteBanners";
import {RequirementForm} from "@/components/event/forms/RequirementForm";
import {EVENT_FORMS_ENABLED} from "@/utils/features";
import {t, tPlural} from "@/i18n/t";

const seenKey = (eventID: string) => `requirement-windows:${eventID}`;
function readSeen(eventID: string): Set<string> {
    try {return new Set(JSON.parse(window.sessionStorage.getItem(seenKey(eventID)) ?? "[]") as string[]);} catch {return new Set();}
}
function writeSeen(eventID: string, seen: Set<string>) {
    try {window.sessionStorage.setItem(seenKey(eventID), JSON.stringify([...seen]));} catch {/* storage is unavailable: the window may come again on a reload */}
}

// How a form that needs an answer reaches the participant (the Presentation the organiser chose): a line of the banner stack
// with a link to it, or a window that opens once per visit. Several at once: one window at a time, and the banner counts the
// rest. A window that holds access back and cannot be dismissed has no way to close it but the send. Not shown on the forms
// page itself. The list is the one of the forms page (read once, again when the window comes back to focus), no polling.
export function RequirementPresentations({event}: {event: PublicEventInfo}) {
    const eventID = event.EventID;
    const pathname = usePathname();
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: EVENT_FORMS_ENABLED, retry: false, staleTime: 30_000, refetchOnWindowFocus: true});
    const [seen, setSeen] = useState<Set<string>>(() => typeof window === "undefined" ? new Set() : readSeen(eventID));
    const [hidden, setHidden] = useState(false);
    if (!EVENT_FORMS_ENABLED || pathname === "/forms") return null;
    // A form that waits for the organiser needs nothing from the person.
    const items = (pending.data ?? []).filter(item => item.State !== "submitted");
    const windowItem = items.find(item => item.Presentation === "modal" && !seen.has(item.Form.ID));
    const listed = items.filter(item => (item.Presentation === "banner" || item.Presentation === "modal") && item !== windowItem);
    const close = (item: PendingEventForm) => setSeen(current => { const next = new Set(current).add(item.Form.ID); writeSeen(eventID, next); return next; });
    const closable = !!windowItem && (windowItem.Dismissible || !windowItem.BlocksNow);

    return <>
        {listed.length > 0 && !hidden && <div className="ib-banner-stack" data-testid="requirement-banner">
            <SiteBanner banner={{
                Text: listed.length === 1 ? t("requirements.banner.one", {name: listed[0].Form.Title}) : tPlural("requirements.banner.many", listed.length),
                LinkURL: listed.length === 1 ? `/forms?form=${listed[0].Form.ID}` : "/forms", LinkLabel: t("requirements.banner.open"),
                Level: listed.some(item => item.BlocksNow || item.Overdue) ? "warning" : "info", Dismissible: listed.every(item => item.Dismissible || !item.BlocksNow),
            }} onDismiss={() => setHidden(true)} />
        </div>}
        {windowItem && <DialogModal open closable={closable} onClose={() => close(windowItem)} size="md" title={windowItem.Form.Title}>
            <RequirementForm key={windowItem.Form.ID} eventID={eventID} event={event} item={windowItem} hideTitle focusFirst onSent={() => close(windowItem)} />
        </DialogModal>}
    </>;
}
