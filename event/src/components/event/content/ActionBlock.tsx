"use client";

import {useSignedInHint} from "@/utils/signedInHint";
import { useLang } from "@/i18n/useT"
import {BusyMark} from "@/components/ui/EventButton";
import {useOptionalRouter} from "@/utils/useOptionalRouter";
import {BlockContent} from "./BlockContent";
import type {BlockLayoutProps} from "./blockLayout";
import {useEffect, useState, type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser, getInvitationInfo, getJoinStatus} from "@/api/clientAuth";
import {useStaffAccess} from "@/components/event/useStaffAccess";
import {useParticipation} from "@/components/event/participation/participationRules";
import {useParticipantPreview} from "@/components/event/ParticipantPreview";
import {t} from "@/i18n/t";
import {joinIntentHref} from "@/utils/joinIntent";
import {ContentLink} from "@/components/ui/ContentLink";

// A label is a node in the constructor, where it is written right on the button.
type Action = {label: ReactNode; kind?: "link" | "join_event"; href?: string};

function safeHref(href: string | undefined): string | undefined {
    if (!href || /[\\\r\n\t]/.test(href) || href.startsWith("//")) return undefined;
    if (href.startsWith("/") || href.startsWith("#")) return href;
    try { const url = new URL(href); return url.protocol === "https:" && !url.username && !url.password ? url.href : undefined; } catch { return undefined; }
}

export function registrationWindowOpen(registrationOpen: boolean, joinPolicy: string, startAt: string, finishAt: string, now: number): boolean {
    if (!registrationOpen) return false;
    const start = Date.parse(startAt);
    const finish = Date.parse(finishAt);
    if (joinPolicy === "locked_at_start" && Number.isFinite(start) && now >= start) return false;
    if (Number.isFinite(finish) && now >= finish) return false;
    return true;
}

export type PreviewViewer = "guest" | "participant" | "moderator";

// What the join action shows for this visitor. «loading» keeps the button's
// space so the page does not jump when the status arrives (B5).
export type JoinState =
    | {kind: "loading"}
    | {kind: "hidden"}
    | {kind: "join"; href: string}
    | {kind: "staffPreview"}
    | {kind: "invite"}
    | {kind: "pending"}
    | {kind: "approved"}
    | {kind: "rejected"};

export function joinState({preview, staff, windowOpen, timeWindowOpen, registerAllowed, identity, status, invitation, signInHref}: {
    preview?: PreviewViewer;
    // Staff cannot join their own event; they get the registration preview instead.
    staff?: boolean;
    windowOpen: boolean;
    timeWindowOpen: boolean;
    // The server's verdict for a signed-in visitor without an application (staff, registration mode, schedule); it overrides windowOpen.
    registerAllowed?: boolean | "loading";
    identity: "loading" | "guest" | "user";
    status?: number | "loading" | "error";
    invitation?: {Invited?: boolean; InvitationExpired?: boolean} | "loading";
    signInHref: string;
}): JoinState {
    if (preview === "participant") return {kind: "approved"};
    if (preview) return windowOpen ? {kind: "join", href: "/join"} : {kind: "hidden"};
    if (identity === "loading") return {kind: "loading"};
    if (identity === "guest") return windowOpen ? {kind: "join", href: signInHref} : {kind: "hidden"};
    if (staff) return {kind: "staffPreview"};
    if (status === "loading" || status === undefined) return {kind: "loading"};
    if (status === "error") return {kind: "hidden"};
    switch (status) {
        case 0:
            if (registerAllowed === "loading") return {kind: "loading"};
            return (registerAllowed ?? windowOpen) ? {kind: "join", href: "/join"} : {kind: "hidden"};
        case 1:
            if (invitation === "loading" || invitation === undefined) return {kind: "loading"};
            // Invitations ignore the registration type but not the registration window.
            if (invitation.Invited) return timeWindowOpen && !invitation.InvitationExpired ? {kind: "invite"} : {kind: "hidden"};
            return {kind: "pending"};
        case 2: return {kind: "approved"};
        case 3: return {kind: "rejected"};
        default: return {kind: "hidden"};
    }
}

const joinLabel = (kind: "invite" | "pending" | "approved" | "rejected") => t(`content.join.${kind}`);

export function ActionBlock({layoutProps, id, title, text, variant, alignment, selected, primaryHeading, preview, previewViewer, actions, registrationOpen, joinPolicy, startAt, finishAt, eventID}: {
    layoutProps?: BlockLayoutProps;
    id: string;
    title: ReactNode;
    text: ReactNode;
    variant?: string;
    alignment?: string;
    selected?: boolean;
    primaryHeading?: boolean;
    preview?: boolean;
    previewViewer?: PreviewViewer;
    actions: Action[];
    registrationOpen: boolean;
    joinPolicy: string;
    startAt: string;
    finishAt: string;
    eventID: string;
}) {
    useLang()
    const participantPreview = useParticipantPreview(eventID);
    const router = useOptionalRouter();
    const hasJoin = actions.some(action => action.kind === "join_event");
    const viewer = preview ? previewViewer ?? "guest" : undefined;
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        if (!hasJoin || !registrationOpen || viewer) return;
        const timer = window.setInterval(() => setNow(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [hasJoin, registrationOpen, viewer]);
    // The preview's registrationOpen is already emulated for its phase; the
    // real clock and join policy must not close it again.
    const timeWindowOpen = viewer ? true : registrationWindowOpen(true, joinPolicy, startAt, finishAt, now);
    const windowOpen = registrationOpen && timeWindowOpen;
    const hinted = useSignedInHint();
    const staff = useStaffAccess(eventID, hasJoin && !viewer);
    const identity = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, enabled: hasJoin && !viewer, retry: false, refetchInterval: false});
    const join = useQuery({queryKey: ["event-join-status", eventID], queryFn: getJoinStatus, enabled: hasJoin && !viewer && !participantPreview.active && !!eventID && !!identity.data, retry: false, refetchInterval: false});
    const invitation = useQuery({queryKey: ["event-invitation-status", eventID], queryFn: () => getInvitationInfo(), enabled: hasJoin && !viewer && !participantPreview.active && join.data === 1, retry: false, refetchInterval: false});
    const participation = useParticipation(eventID, hasJoin && !viewer && join.data === 0);
    // A guest goes to /join like everyone else: the session page sends them to the sign-in and
    // remembers, in this browser, that the registration was asked for (joinIntent.ts).
    const signInHref = "/join";
    const state = hasJoin ? joinState({
        preview: viewer, staff: !participantPreview.active && staff.staff, windowOpen: participantPreview.active || windowOpen, timeWindowOpen, signInHref,
        registerAllowed: participantPreview.active ? true : participation.isPending ? "loading" : participation.data ? participation.data.Register.Allowed : undefined,
        // Without the sign-in hint the visitor is read as a guest at once: the button comes with the page.
        identity: participantPreview.active ? "user" : identity.isPending ? hinted ? "loading" : "guest" : identity.data ? "user" : "guest",
        status: participantPreview.active ? participantPreview.state!.status : join.isPending ? "loading" : join.isError ? "error" : join.data,
        invitation: participantPreview.active ? {Invited:false,InvitationExpired:false} : invitation.isPending ? "loading" : invitation.data,
    }) : {kind: "hidden" as const};
    // A signed-in visitor's “Join” carries this browser's intent, so a registration without fields is sent at once.
    const joinIntent = !viewer && !participantPreview.active && !!identity.data;
    const visible = actions.flatMap((action, index): {index: number; label: ReactNode; href?: string; status?: "loading" | "static"; intent?: boolean}[] => {
        if (action.kind !== "join_event") {
            const href = safeHref(action.href);
            return href && action.label ? [{href, label: action.label, index}] : [];
        }
        switch (state.kind) {
            // No way in is said, not left silent.
            case "hidden": return windowOpen ? [] : [{label: t("content.join.closed"), index, status: "static"}];
            case "loading": return action.label ? [{label: action.label, index, status: "loading"}] : [];
            case "join": return action.label ? [{href: state.href, label: action.label, index, intent: joinIntent && !!router}] : [];
            case "staffPreview": return [];
            case "invite": return [{href: "/invite", label: joinLabel("invite"), index}];
            case "approved": return [{href: "/challenges", label: joinLabel("approved"), index}];
            case "pending": case "rejected": return [{label: joinLabel(state.kind), index, status: "static"}];
        }
    });
    if (!visible.length && !title && !text) return null;
    const branded = variant === "mass";
    return <section className={`ib-block ib-block-cta${branded ? " ib-mass ib-mass-waves" : ""}${!title && !text ? " ib-block-cta--buttons-only" : ""} ib-block-cta--actions-${alignment ?? "end"}`} id={id} {...layoutProps} data-preview-selected={selected || undefined}>
        <BlockContent constrained={layoutProps?.["data-layout-width"]}><div>{title && (primaryHeading ? <h1 className="ib-block-cta__title">{title}</h1> : <h2 className="ib-block-cta__title">{title}</h2>)}{text && <p className="ib-block-cta__text">{text}</p>}</div>
            {visible.length > 0 && <div className="ib-block-cta__acts">{visible.map(action => {
                // The first thing one can press is the main one: a word about the registration is not a button.
                const position = action.status === "static" ? -1 : visible.filter(item => item.status !== "static").indexOf(action);
                const className = `ib-btn${position === 0 ? branded ? " ib-btn--mass" : " ib-btn--primary" : branded ? " ib-btn--mass-outline" : ""}`;
                if (action.status === "loading") return <span key={action.index} className={`${className} ib-block-cta__reserved`} aria-hidden="true">{action.label}<BusyMark /></span>;
                // A word about the registration, not a control: it must not look like one.
                if (action.status === "static") return <span key={action.index} className="event-cta-note" role="status">{action.label}</span>;
                return <ContentLink key={action.index} className={className} href={action.href!} onClick={action.intent ? click => {
                    if (click.button !== 0 || click.metaKey || click.ctrlKey || click.shiftKey || click.altKey) return;
                    click.preventDefault();
                    router!.push(joinIntentHref(eventID));
                } : undefined}>{action.label}</ContentLink>;
            })}</div>}
        </BlockContent>
    </section>;
}
