"use client";

import {useT} from "@/i18n/useT";
import {ManageDialog} from "../invites/ManageDialog";
import {personLabel, type AddPerson} from "./addModel";

export type DoneGroup = {title: string; rows: {key: string; label: string; reason?: string}[]};
export type Done = {title: string; note?: string; groups: DoneGroup[]};

export const rowsOf = (people: AddPerson[]) => people.map(person => ({key: person.key, label: personLabel(person)}));
export const group = (title: string, rows: DoneGroup["rows"]): DoneGroup[] => rows.length ? [{title, rows}] : [];

/** What the addition came to. */
export function DoneView({done, onMore, onClose}: {done: Done; onMore: () => void; onClose: () => void}) {
    const t = useT()
    return <ManageDialog open onOpenChange={next => {if (!next) onClose();}} size="md" title={done.title}
        footer={<><button className="ib-btn" type="button" onClick={onMore}>{t("manage.add.done.more")}</button><button className="ib-btn ib-btn--primary" type="button" onClick={onClose}>{t("manage.add.done.ready")}</button></>}>
        <div className="add-window">
            {done.note && <p className="event-modal__summary" role="status">{done.note}</p>}
            {done.groups.map(item => <section className="add-group" key={item.title}><h3>{item.title}</h3><ul>{item.rows.map(row => <li key={row.key}>{row.label}{row.reason && <small>{row.reason}</small>}</li>)}</ul></section>)}
        </div>
    </ManageDialog>;
}
