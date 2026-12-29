"use client";

import {useEffect, useRef, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {createManageTeams, sendInvitations, type BatchTeamIssue} from "@/api/manageInvites";
import {getManageParticipants} from "@/api/manageParticipants";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {useT} from "@/i18n/useT";
import {useHasKey} from "../managerContext";
import {withTyped} from "../invites/emailChips";
import {addPeople, answersTo, entryOf, fromChip, fromMember, type AddPerson} from "./addModel";

export const addLimit = 200;

/** The people being added: the list, what stands in the way of each and the check with the server. */
export function usePeopleList({eventID, slot, targetID, newTeam, max, taken, sendEmails, done}: {
    eventID: string;
    slot: string;
    /** The team they are added to. */
    targetID?: string;
    /** They make a team that does not exist yet: its name, for the check. */
    newTeam?: {name: string};
    max: number | null;
    /** Seats of the team already taken; null where there is no team. */
    taken: number | null;
    sendEmails: boolean;
    done: boolean;
}) {
    const t = useT()
    const has = useHasKey();
    const [people, setPeople] = useSessionDraftState<AddPerson[]>(`${slot}-people`, [], {open: true});
    const [typed, setTyped] = useState("");
    const [captainChosen, setCaptain] = useSessionDraftState(`${slot}-captain`, "", {open: true});
    const [checked, setChecked] = useState<{people: Record<string, string>; team: BatchTeamIssue[]; returning?: string[]}>({people: {}, team: []});
    // People of the event without a team can be put in one; without a team there is nothing to add them to.
    const seatsThem = (!!newTeam || !!targetID) && has("event.participants.list");
    const participants = async (search: string) => (await getManageParticipants(eventID, {kind: "participants", ...(search ? {search} : {})}, null, 100)).Items;
    // Who already takes part is marked in the search; only one without a team can be chosen, and only for a team.
    const members = async (search: string) => (await participants(search)).map(person => ({...fromMember(person), inTeam: person.TeamID ? person.TeamName ?? "" : undefined}));
    const blocked = (person: {member?: boolean; inTeam?: string}) => person.inTeam !== undefined ? t("manage.add.inTeam", {team: person.inTeam}) : person.member && !seatsThem ? t("manage.add.member") : undefined;
    const known = useQuery({queryKey: ["event-people", eventID, "teamless"], queryFn: async () => (await participants("")).filter(person => !person.TeamID).map(fromMember), enabled: seatsThem, retry: false, refetchOnWindowFocus: false});
    // A complete address still in the field counts as added; one that is a participant's is that participant.
    const listed = withTyped([], typed).map(fromChip).reduce((list, person) => addPeople(list, [person]), people)
        .map(person => person.userID ? person : known.data?.find(member => member.email === person.email) ?? person);

    const issueText = (code: string) => t(`manage.add.issue.${code}`, {max: max ?? ""});
    // What stands in the way of each person: what is seen here, what the server's check said, and the size of the team.
    const errors: Record<string, string> = {};
    for (const person of listed) {
        if (!person.valid) errors[person.key] = issueText("email_invalid");
        else if (person.member && !newTeam && !targetID) errors[person.key] = issueText("already_participant");
        else if (checked.people[person.key]) errors[person.key] = issueText(checked.people[person.key]);
    }
    let over = false;
    if (max !== null && taken !== null) {
        let seats = taken;
        for (const person of listed) {
            if (errors[person.key]) continue;
            if (seats >= max) {errors[person.key] = t("manage.add.overMax", {max}); over = true;}
            else seats++;
        }
    }
    const good = listed.filter(person => !errors[person.key]);
    const captain = good.some(person => person.key === captainChosen) ? captainChosen : good[0]?.key ?? "";
    const name = newTeam?.name.trim() ?? "";

    // The check before anything is made: the same questions the server asks when it adds, with nothing written.
    const asked = listed.filter(person => person.valid && !(!newTeam && person.member));
    const signature = JSON.stringify([targetID, asked.map(person => person.key), newTeam ? [name, captain] : null]);
    const sequence = useRef(0);
    useEffect(() => {
        const current = ++sequence.current;
        if (!asked.length || done) return;
        const timer = setTimeout(async () => {
            try {
                const bad: Record<string, string> = {};
                let team: BatchTeamIssue[] = [];
                let returning: string[] = [];
                if (!newTeam) {
                    const results = await sendInvitations(eventID, asked.slice(0, addLimit).map(entryOf), targetID || undefined, sendEmails, false, true);
                    for (const person of asked) {
                        const code = results.find(result => answersTo(person, result))?.Code;
                        if (code) bad[person.key] = code;
                    }
                    returning = asked.filter(person => results.some(result => result.Returning && answersTo(person, result))).map(person => person.key);
                } else {
                    // Without a name yet the members are still checked, under one nobody has.
                    const lead = asked.find(person => person.key === captain) ?? asked[0];
                    const result = await createManageTeams(eventID, [{Name: name.length >= 3 ? name : `check-${crypto.randomUUID().slice(0, 8)}`, ...(lead.userID ? {CaptainUserID: lead.userID} : {CaptainEmail: lead.email}), Members: asked.map(entryOf)}], true, true, sendEmails);
                    for (const person of asked) {
                        const issue = result.Issues.find(item => answersTo(person, item));
                        if (issue) bad[person.key] = issue.Code;
                    }
                    returning = asked.filter(person => result.Returning?.some(item => answersTo(person, item))).map(person => person.key);
                    team = result.Issues.filter(item => !item.Email && !item.UserID);
                }
                if (current === sequence.current) setChecked({people: bad, team, returning});
            } catch {
                // The check only saves a round trip: what it could not ask is answered when adding.
            }
        }, 400);
        return () => clearTimeout(timer);
    }, [signature]); // eslint-disable-line react-hooks/exhaustive-deps

    return {
        /** Who of the listed was in the event before. */
        returning: (person: AddPerson) => !!checked.returning?.includes(person.key),
        people, setPeople, typed, setTyped, listed, errors, over, good, captain, setCaptain, checked, setChecked,
        members: has("event.participants.list") ? members : undefined, blocked,
        /** A check still on its way must not answer after the real addition. */
        stopCheck: () => {sequence.current++;},
        reset: () => {setPeople([]); setTyped(""); setCaptain(""); setChecked({people: {}, team: []});},
    };
}
