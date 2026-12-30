import type {PersonHint} from "@ui/people/lookup";
import type {ParticipantAnswers} from "@/api/participantForm";
import {addChips, chipName, type EmailChip} from "../invites/emailChips";

// One person of the add window: typed or pasted as an address, read from a file, or found by name. A found one is sent
// by id and shown by the partly hidden address the search gives.
export type AddPerson = {key: string; email: string; userID?: string; name: string; hint: string; firstName: string; lastName: string; valid: boolean; fields?: ParticipantAnswers; missing?: string[];
    /** Already takes part, without a team. */
    member?: boolean};

export const fromChip = (chip: EmailChip): AddPerson => ({key: chip.email, email: chip.email, name: chipName(chip), hint: "", firstName: chip.firstName, lastName: chip.lastName, valid: chip.valid, ...(chip.fields ? {fields: chip.fields, missing: chip.missing ?? []} : {})});

export const fromHit = (hit: PersonHint): AddPerson => ({key: hit.ID, email: "", userID: hit.ID, name: `${hit.FirstName ?? ""} ${hit.LastName ?? ""}`.trim() || hit.EmailHint, hint: hit.EmailHint, firstName: "", lastName: "", valid: true});

export const fromMember = (person: {UserID: string; Name: string; Email: string}): AddPerson => ({key: person.UserID, email: person.Email.toLowerCase(), userID: person.UserID, name: person.Name || person.Email, hint: person.Email, firstName: "", lastName: "", valid: true, member: true});

export const fromAddresses = (addresses: string[]): AddPerson[] => addChips([], addresses.map(email => ({email}))).map(fromChip);

/** Nobody stands twice; a later entry only brings names and answers the first one lacks. */
export function addPeople(list: AddPerson[], more: AddPerson[]): AddPerson[] {
    const next = [...list];
    for (const person of more) {
        const at = next.findIndex(item => item.key === person.key);
        if (at < 0) next.push(person);
        else next[at] = {...next[at], name: next[at].name || person.name, firstName: next[at].firstName || person.firstName, lastName: next[at].lastName || person.lastName, fields: next[at].fields ?? person.fields, missing: next[at].missing ?? person.missing};
    }
    return next;
}

export const personLabel = (person: AddPerson) => person.name || person.email;

/** What the server is told about a person. */
export const entryOf = (person: AddPerson) => ({
    ...(person.userID ? {UserID: person.userID} : {Email: person.email, FirstName: person.firstName, LastName: person.lastName}),
    ...(person.fields && Object.keys(person.fields).length ? {Fields: person.fields} : {}),
});

/** The answer of the server names a person as the request did: by address or by id. */
export const answersTo = (person: AddPerson, answer: {Email?: string; UserID?: string | null}) => person.userID ? answer.UserID === person.userID : !!answer.Email && answer.Email.toLowerCase() === person.email.toLowerCase();
