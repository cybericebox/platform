"use client";

import { useT } from "@/i18n/useT"
import Link from "next/link";
import {useQuery} from "@tanstack/react-query";
import {blockingHref, type BoardBlocking} from "@/api/participantChallenges";
import {getPendingEventForms} from "@/api/participantEventForms";
import {getNavigationPages} from "@/api/navigationPages";
import {comparePageOrder} from "@/components/event/content/pageNavigationOrder";
import {Check} from "lucide-react";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {StateScene} from "./StateScene";
import {richMessage} from "./richMessage";

// What is missing, by what it is: a form is filled in («Спершу заповніть»), a page is confirmed («Спершу підтвердьте»);
// a form already sent waits for the organiser's check («Відповідь на перевірці»).
function Line({item, className, keyName}: {item: BoardBlocking; className: string; keyName: string}) {
    const t = useT()
    return <p className={className}>{richMessage(t(keyName), {name: <Link className="ib-link" href={blockingHref(item)}>{item.Title}</Link>})}</p>;
}

function FormLine({item, className, eventID}: {item: BoardBlocking; className: string; eventID: string}) {
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: !!eventID, retry: false, staleTime: 30_000, refetchOnWindowFocus: false});
    const checking = pending.data?.find(entry => entry.Form.ID === item.ID)?.State === "submitted";
    return <Line item={item} className={className} keyName={checking ? "challenges.blockedChecking" : "challenges.blockedForm"} />;
}

// One line for every page or form that has to be confirmed or filled in first, each with the way to it.
export function BlockedLines({items, className = "event-blocked"}: {items: BoardBlocking[]; className?: string}) {
    const eventID = useParticipantContext()?.event.EventID ?? "";
    return <>{items.map(item => {
        const key = `${item.Kind}:${item.ID || item.Slug || item.Title}`;
        return item.Kind === "form" ? <FormLine key={key} item={item} className={className} eventID={eventID} /> : <Line key={key} item={item} className={className} keyName="challenges.blocked" />;
    })}</>;
}

// The tasks as a whole wait for it: the page says so and leads to where one agrees or fills in. Nothing is agreed here,
// a page is read and confirmed on its own page only. The button leads to the first thing still to do; several also have a
// row each, where the pages already agreed with stay, marked, in the order of the menu.
export function BlockedPage({items: asked}: {items: BoardBlocking[]}) {
    const t = useT()
    // New obligatory fields have no name of their own: they are filled on «Моя участь».
    const items = asked.map(item => item.Kind === "fields" && !item.Title ? {...item, Title: t("challenges.myParticipation")} : item);
    const participant = useParticipantContext();
    const eventID = participant?.event.EventID ?? "";
    const forms = items.filter(item => item.Kind !== "page").length;
    const agreed = (participant?.participantInfo?.AgreedPages ?? []).filter(page => !items.some(item => item.Kind === "page" && item.Slug === page.Slug));
    const several = items.length + agreed.length > 1;
    const pages = useQuery({queryKey: ["event-navigation-pages", eventID, true], queryFn: () => getNavigationPages(eventID), enabled: !!eventID && several, retry: false, refetchOnWindowFocus: false});
    const pending = useQuery({queryKey: ["event-pending-forms", eventID], queryFn: () => getPendingEventForms(eventID), enabled: !!eventID && items.some(item => item.Kind === "form"), retry: false, staleTime: 30_000, refetchOnWindowFocus: false});
    const state = (item: BoardBlocking) => item.Kind === "page" ? t("challenges.gate.state.page")
        : pending.data?.find(entry => entry.Form.ID === item.ID)?.State === "submitted" ? t("challenges.gate.state.checking") : t("challenges.gate.state.form");
    const only = items.length === 1 ? items[0] : null;
    const title = forms === 0 ? "challenges.gate.agree" : forms === items.length ? "challenges.gate.fill" : "challenges.gate.both";
    const order = [...(pages.data ?? [])].sort(comparePageOrder).map(page => page.Slug);
    // Forms and pages outside the menu keep their place at the end.
    const place = (slug: string) => { const index = order.indexOf(slug); return index < 0 ? order.length : index; };
    const rows = [
        ...agreed.map(page => ({key: `page:${page.Slug}`, slug: page.Slug, href: `/${page.Slug}`, title: page.Title, state: null as string | null})),
        ...items.map(item => ({key: `${item.Kind}:${item.ID || item.Slug || item.Title}`, slug: item.Slug, href: blockingHref(item), title: item.Title, state: state(item) as string | null})),
    ].sort((left, right) => place(left.slug) - place(right.slug));
    const next = rows.find(row => row.state !== null);
    return <StateScene kind="closed" title={t(title)}>
        {several && <ul className="event-gates">{rows.map(row => <li key={row.key}>
            <Link className="ib-link" href={row.href}>{row.title}</Link>
            {row.state === null ? <span className="is-done"><Check aria-hidden="true" />{t("challenges.gate.state.agreed")}</span> : <span>{row.state}</span>}
        </li>)}</ul>}
        {only && !several && state(only) === t("challenges.gate.state.checking") && <p className="event-scene__note">{t("challenges.gate.state.checking")}</p>}
        {next && <Link className="ib-btn ib-btn--primary event-named-btn" href={next.href}><span>{t("challenges.gate.open", {name: next.title})}</span></Link>}
    </StateScene>;
}
