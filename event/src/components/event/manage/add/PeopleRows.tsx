"use client";

import {X} from "lucide-react";
import {useT} from "@/i18n/useT";
import {personLabel, type AddPerson} from "./addModel";

// The people already added: who, what stands in the way (at the person it concerns), and in a team who is the captain.
export function PeopleRows({people, errors, note, captain, onCaptain, onRemove, disabled}: {
    people: AddPerson[];
    errors: Record<string, string>;
    /** What happens to a person without an error; empty when nothing is worth saying. */
    note: (person: AddPerson) => string;
    captain?: string;
    onCaptain?: (key: string) => void;
    onRemove: (key: string) => void;
    disabled?: boolean;
}) {
    const t = useT()
    if (!people.length) return null;
    return <ul className="add-list">{people.map(person => {
        const error = errors[person.key];
        const sub = error || [person.name && person.name !== person.hint ? person.hint : "", note(person)].filter(Boolean).join(" · ");
        const label = personLabel(person);
        return <li key={person.key} className={`add-person${error ? " is-error" : ""}`}>
            <span className="add-person__who"><b>{label}</b>{sub && <small>{sub}</small>}</span>
            {onCaptain && !error && (captain === person.key
                ? <span className="ib-tag ib-tag--sm ib-tag--role">{t("manage.teams.captain")}</span>
                : <button type="button" className="ib-btn add-person__captain" disabled={disabled} onClick={() => onCaptain(person.key)} aria-label={t("manage.add.makeCaptainOf", {name: label})}>{t("manage.add.makeCaptain")}</button>)}
            <button type="button" className="ib-icon-btn" disabled={disabled} aria-label={t("manage.invites.chips.remove", {email: label})} onClick={() => onRemove(person.key)}><X size={16} aria-hidden="true" /></button>
        </li>;
    })}</ul>;
}
