"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {z} from "zod";
import {useParticipantContext} from "./ParticipantShell";
import {useParticipantPreview} from "./ParticipantPreview";
import {DemoPageConfirm} from "./demoGates";
import {requireApiOrigin} from "@/utils/origins";
import {confirmPage} from "@/api/pageConfirm";
import {toastFailure} from "@/components/ui/toastApiError";
import {AgreeStrip} from "./AgreeStrip";
import {useAfterAgreement} from "./useAfterAgreement";

// The button at the end of a page the organizer marked «blocks until done»: the page itself says it waits for this
// person (AwaitsConfirmation), the button confirms it, and the way on stands beside what it turns into.
// Nobody confirms for another person.
export function BlockingPageConfirm({eventID, slug, label, align, agreedLabel, agreedAt}: {eventID: string; slug: string; /** The organiser's words for the button; none: the usual ones. */ label?: string; /** Where the organiser put it: left, center or right. */ align?: string | null;
    /** The words of the button once agreed, and when this person agreed; no time: not yet. */ agreedLabel?: string | null; agreedAt?: string | null}) {
    const t = useT()
    const queryClient = useQueryClient();
    const [busy, setBusy] = useState(false);
    // When this person has just pressed: the strip changes before the page is read again.
    const [pressed, setPressed] = useState<string | null>(null);
    const at = agreedAt ?? pressed;
    const next = useAfterAgreement(eventID, slug, !!at);
    async function confirm() {
        if (busy) return;
        setBusy(true);
        try {
            await confirmPage(eventID, slug);
            setPressed(new Date().toISOString());
            queryClient.setQueryData<PageAgreementState>(["event-page-awaits", eventID, slug], state => state && {...state, agreedAt: new Date().toISOString()});
            void queryClient.invalidateQueries({queryKey: ["event-client-page", eventID, slug]});
            void queryClient.invalidateQueries({queryKey: ["event-participant-info", eventID]});
            void queryClient.invalidateQueries({queryKey: ["event-participation", eventID]});
            // The page no longer holds the tasks; a board read while it did is dropped, so the old state never flashes.
            queryClient.setQueryData<{Blocking?: {Kind: string; Slug: string}[] | null}>(["event-participant-info", eventID], info => info && {...info, Blocking: info.Blocking?.filter(item => !(item.Kind === "page" && item.Slug === slug))});
            await queryClient.resetQueries({queryKey: ["event-own-challenges", eventID]});
        } catch (failure) { toastFailure(failure, t("challenges.confirmFailed")); }
        finally { setBusy(false); }
    }
    return <AgreeStrip align={align} label={label} agreedLabel={agreedLabel} agreedAt={at} busy={busy} onAgree={() => void confirm()} next={next} />;
}

// The agreement of a page as this person has it, asked privately: false when the page asks nothing of them, else the
// words of its button and, once agreed, when.
export type PageAgreementState = false | {button: string; agreedText: string; align: string; agreedAt: string | null};
export async function pageAwaits(eventID: string, slug: string): Promise<PageAgreementState> {
    const response = await fetch(`${requireApiOrigin()}/api/events/${encodeURIComponent(eventID)}/content/pages/${encodeURIComponent(slug)}`, {credentials: "include", cache: "no-store", headers: {Accept: "application/json"}});
    if (!response.ok) return false;
    const data = z.object({Data: z.object({AwaitsConfirmation: z.boolean().optional(), AgreedAt: z.string().nullish(), AgreeText: z.string().nullish(), AgreedText: z.string().nullish(), AgreeAlign: z.string().nullish()})}).parse(await response.json()).Data;
    const agreedAt = data.AwaitsConfirmation === true ? null : data.AgreedAt ?? null;
    if (data.AwaitsConfirmation !== true && !agreedAt) return false;
    return {button: data.AgreeText ?? "", agreedText: data.AgreedText ?? "", align: data.AgreeAlign ?? "", agreedAt};
}
// A public page is drawn by the shared server render, which holds nothing personal. A signed-in participant (not a guest,
// not a preview) asks the page itself, privately, whether it asks this person to agree; only then the button appears, at the
// bottom of the page, so nothing above it moves. A guest sends no request.
export function PageConfirmGate({eventID, slug}: {eventID: string; slug: string}) {
    const participant = useParticipantContext();
    const preview = useParticipantPreview(eventID);
    const awaits = useQuery({
        queryKey: ["event-page-awaits", eventID, slug],
        queryFn: () => pageAwaits(eventID, slug),
        enabled: !!participant && !preview.active, retry: false, refetchOnWindowFocus: false,
    });
    if (preview.active) return <DemoPageConfirm eventID={eventID} slug={slug} />;
    return awaits.data ? <BlockingPageConfirm eventID={eventID} slug={slug} label={awaits.data.button} align={awaits.data.align} agreedLabel={awaits.data.agreedText} agreedAt={awaits.data.agreedAt} /> : null;
}
