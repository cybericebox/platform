"use client";

import Link from "next/link";
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {Eye, Presentation, User} from "lucide-react";
import {useState} from "react";
import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {useSideMenuFolded} from "@ui/side-menu/SideMenu";
import {useT} from "@/i18n/useT";
import {BusyMark} from "@/components/ui/EventButton";
import {useMenuKeys} from "@/utils/useMenuKeys";
import {useParticipantPreview} from "./ParticipantPreview";

export const PREVIEW_KEY = "event.preview.participant";
const PLAY_KEY = "event.labs.moderator-team.use";

type Viewer = {eventID: string; registration?: number; keys?: string[]; canManage: boolean};

// Who may play as a participant of the organisers' team, and who may run the demonstration.
const mayPlay = ({keys, canManage}: Viewer) => keys ? keys.includes(PREVIEW_KEY) && keys.includes(PLAY_KEY) : canManage;
const mayShow = ({keys, canManage}: Viewer) => canManage && (keys ? keys.includes(PREVIEW_KEY) : true);

function useDemoState() {
    const t = useT();
    const preview = useParticipantPreview();
    const busy = preview.exiting || preview.resetting;
    return {preview, busy, label: busy ? t(preview.exiting ? "participantPreview.exiting" : "participantPreview.resetting") : null};
}

// «Демонстрація»: the one mode that is started and ended, a show with the demonstration modules from registration
// to results.
export function DemoEntry(viewer: Viewer) {
    const t = useT();
    const {preview, busy, label} = useDemoState();
    if (!mayShow(viewer)) return null;
    const name = label ?? t("viewAs.way.demo");
    return <HoverTooltip className="w-full" side="right" text={t("viewAs.way.demo.tip")}><button type="button" className="ib-admin-side__item" disabled={busy} aria-busy={busy || undefined} onClick={() => preview.start(viewer.eventID, viewer.registration)}>
        {busy ? <BusyMark /> : <Presentation aria-hidden="true" />}<span className="ib-admin-side__label">{name}</span>
    </button></HoverTooltip>;
}

// The one line of the panel's menu about looking at the event: the two ways in a small menu over it, or at once the
// only one the person has. Whoever has neither is led to the event's main page.
export function ViewEventEntry(viewer: Viewer) {
    const t = useT();
    const {preview, busy, label} = useDemoState();
    const folded = useSideMenuFolded();
    const [open, setOpen] = useState(false);
    const input = useMenuKeys();
    const play = mayPlay(viewer), show = mayShow(viewer);
    const name = label ?? t("participantPreview.enter");
    const icon = busy ? <BusyMark /> : <Eye aria-hidden="true" />;
    const text = <>{icon}<span className="ib-admin-side__label">{name}</span></>;
    if (show && !play) return <DemoEntry {...viewer} />;
    if (!show) return <HoverTooltip className="w-full" side="right" text={folded ? name : ""}><Link className="ib-admin-side__item" href={play ? "/challenges" : "/"}>{text}</Link></HoverTooltip>;
    return <DropdownMenu.Root modal={false} open={open} onOpenChange={setOpen}>
        <HoverTooltip className="w-full" side="right" text={folded && !open ? name : ""} off={open}><DropdownMenu.Trigger {...input.trigger} type="button" className="ib-admin-side__item" disabled={busy} aria-busy={busy || undefined}>{text}</DropdownMenu.Trigger></HoverTooltip>
        <DropdownMenu.Portal><DropdownMenu.Content {...input.menu} className="ib-listbox event-view-as__menu ib-menu-desc" side="top" align="start" sideOffset={8} collisionPadding={8}>
            <DropdownMenu.Item className="ib-menu-desc__row" asChild>
                <Link href="/challenges"><User aria-hidden="true" /><span><b>{t("viewAs.way.participant")}</b><small>{t("viewAs.way.participant.note")}</small></span></Link>
            </DropdownMenu.Item>
            <DropdownMenu.Item className="ib-menu-desc__row" onSelect={() => preview.start(viewer.eventID, viewer.registration)}>
                <Presentation aria-hidden="true" /><span><b>{t("viewAs.way.demo")}</b><small>{t("viewAs.way.demo.note")}</small></span>
            </DropdownMenu.Item>
        </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>;
}
