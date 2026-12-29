"use client";

import {Upload} from "lucide-react";
import type {ReactNode} from "react";
import {useT} from "@/i18n/useT";
import {PeopleAddField} from "./PeopleAddField";
import {PeopleRows} from "./PeopleRows";
import type {usePeopleList} from "./usePeopleList";

/** The field of the people, who is added so far and, in a team, who is the captain. */
export function PeopleSection({id, list, slot, label, help, counter, short, sendEmails, disabled, captain, full, children}: {
    id: string;
    list: ReturnType<typeof usePeopleList>;
    slot: string;
    label: string;
    help?: ReactNode;
    counter: string;
    /** The counter is red: too many, or too few once the person tried to go on. */
    short?: boolean;
    sendEmails: boolean;
    disabled?: boolean;
    /** A new team: one of them is its captain. */
    captain?: boolean;
    full?: boolean;
    children?: ReactNode;
}) {
    const t = useT()
    const {people, setPeople, setTyped, listed, errors, over} = list;
    return <div className="ib-field">
        <span className="add-label"><span className="add-label__name"><label className="ib-field__label" htmlFor={id}>{label}<span className="ib-field__req" aria-label={t("common.required")}>*</span></label>{help}</span>
            <small className={short || over ? "is-error" : undefined} role="status">{counter}</small></span>
        <PeopleAddField id={id} draftSlot={`${slot}-typed`} people={people} onChange={setPeople} onTyped={setTyped} members={list.members} blocked={list.blocked} autoFocus disabled={disabled} placeholder={t(full ? "manage.add.full" : "manage.add.search")} />
        <PeopleRows people={listed.filter(person => people.some(item => item.key === person.key || item.email === person.email))} errors={errors} disabled={disabled}
            note={person => [list.returning(person) ? t("manage.add.returning") : "", t(person.member ? "manage.add.member" : sendEmails ? "manage.add.willMail" : "manage.add.noLetter")].filter(Boolean).join(" · ")}
            {...(captain ? {captain: list.captain, onCaptain: list.setCaptain} : {})}
            onRemove={key => {const gone = listed.find(person => person.key === key); setPeople(people.filter(person => person.key !== key && person.email !== (gone?.email || " ")));}} />
        {children}
    </div>;
}

export function CsvLink({label, disabled, onClick}: {label: string; disabled?: boolean; onClick: () => void}) {
    return <button type="button" className="add-link" disabled={disabled} onClick={onClick}><Upload size={16} aria-hidden="true" />{label}</button>;
}
