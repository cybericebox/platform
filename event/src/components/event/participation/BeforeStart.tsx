import Link from "next/link";
import {Check} from "lucide-react";
import {useT} from "@/i18n/useT";
import {useEventVpn} from "@/components/event/vpn/EventVpn";
import {blockingHref, type BoardBlocking} from "@/api/participantChallenges";
import {useParticipantContext} from "@/components/event/ParticipantShell";
import {formatDateTime} from "@/utils/dateTime";
import {Card} from "./participationBlocks";

export type Todo = {key: string; title: string; note: string; done: boolean; href?: string; run?: () => void; action?: string};

// What is left to do before the start, each line with the way to do it. Only what the server tells.
export function BeforeStart({todos, blocking = []}: {todos: Todo[]; blocking?: BoardBlocking[]}) {
    const t = useT()
    const vpn = useEventVpn();
    // The pages this person has already agreed with stay in the list, done.
    const agreed = useParticipantContext()?.participantInfo.AgreedPages ?? [];
    const rows: Todo[] = [
        ...todos,
        ...agreed.map(page => ({key: `agreed:${page.Slug}`, title: page.Title, done: true, note: t("participation.my.pageAgreed", {time: formatDateTime(page.AgreedAt)})})),
        ...blocking.map(item => ({key: `${item.Kind}:${item.ID || item.Slug}`, title: item.Title, done: false, href: blockingHref(item),
            note: t(item.Kind === "form" ? "participation.my.formWaits" : "participation.my.pageWaits"), action: t(item.Kind === "form" ? "participation.my.fill" : "participation.my.confirm")})),
        ...(vpn.available ? [{key: "vpn", title: t("nav.pin.vpn"), done: vpn.connected === true, note: t(vpn.connected ? "participation.my.vpnDone" : "participation.my.vpnNote"), run: vpn.openVpn, action: t("participation.my.vpnSetup")}] : []),
    ];
    if (!rows.length) return null;
    return <Card title={t("participation.my.before")} flush>
        <ul className="event-pp-todo">{rows.map(row => <li key={row.key} className={row.done ? "is-done" : undefined}>
            <span className="event-pp-todo__mark" aria-hidden="true">{row.done && <Check size={14} />}</span>
            <div><strong>{row.title}</strong><small>{row.note}</small></div>
            {!row.done && row.action && (row.href
                ? <Link className="ib-btn" href={row.href}>{row.action}</Link>
                : <button type="button" className="ib-btn" onClick={row.run}>{row.action}</button>)}
        </li>)}</ul>
    </Card>;
}
