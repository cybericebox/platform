"use client";

import {useId, useRef, useState, type FormEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {apiErrorText} from "@/api/apiErrors";
import {getManageConfig} from "@/api/manage";
import {sendInvitations, type InvitationResult} from "@/api/manageInvites";
import {loadTeams} from "@/api/managePeople";
import {changeManageTeamMember} from "@/api/manageTeams";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {EventLoadError} from "@/components/event/EventLoadError";
import {ManageFieldHelp} from "@/components/event/manage/ManageFieldLabel";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {toastFailure} from "@/components/ui/toastApiError";
import type {FilePickerHandle} from "@/components/ui/EventFilePicker";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {useHasKey} from "../managerContext";
import {CsvField} from "../invites/CsvField";
import {buildSchema, exampleRow, fieldHelp, templateHeader} from "../invites/csvFields";
import {inviteColumns, parseInviteCsv, type CsvIssue} from "../invites/inviteCsv";
import {ManageDialog} from "../invites/ManageDialog";
import {MissingFieldsSummary} from "../invites/MissingFieldsSummary";
import {addPeople, answersTo, entryOf, fromChip, personLabel, type AddPerson} from "./addModel";
import {DoneView, group, rowsOf, type Done} from "./DoneView";
import {CsvLink, PeopleSection} from "./PeopleSection";
import {addLimit, usePeopleList} from "./usePeopleList";
import "./add.css";

// «Додати учасників», also the window of one team: the people go to it. The extra questions of the form are each
// person's own to answer.
export function AddPeopleDialog({eventID, teamMode, team, onClose, onAdded}: {
    eventID: string;
    /** The event is played in teams. */
    teamMode: boolean;
    /** The window of one team. */
    team?: {ID: string; Name: string; Seats?: number} | null;
    onClose: () => void;
    onAdded: () => Promise<void>;
}) {
    const t = useT()
    const id = useId();
    const has = useHasKey();
    const slot = team ? `add-${team.ID}` : "add";
    const [file, setFile] = useState(false);
    const [teamChoice, setTeamChoice] = useSessionDraftState(`${slot}-team`, "", {open: true});
    const [sendEmails, setSendEmails] = useState(true);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState<Done | null>(null);
    const [csvName, setCsvName] = useState<string | null>(null);
    const [csvIssues, setCsvIssues] = useState<CsvIssue[]>([]);

    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), enabled: teamMode && has("event.settings.read"), retry: false, refetchOnWindowFocus: false});
    const max = config.data?.MaxTeamSize || null;
    const choosesTeam = !team && teamMode && has("event.teams.update");
    const teams = useQuery({queryKey: ["event-people", eventID, "team-options"], queryFn: () => loadTeams(eventID), enabled: choosesTeam, refetchOnWindowFocus: false});
    const participantForm = useQuery({queryKey: ["event-management-participant-form", eventID], queryFn: () => getManageParticipantForm(eventID), enabled: file, refetchOnWindowFocus: false});
    const peoplePicker = useRef<FilePickerHandle | null>(null);
    const droppedFiles = useRef<File[] | null>(null);
    const attachPeoplePicker = (handle: FilePickerHandle | null) => {
        peoplePicker.current = handle;
        if (handle && droppedFiles.current) {handle.take(droppedFiles.current); droppedFiles.current = null;}
    };

    const targetID = team?.ID ?? (choosesTeam ? teamChoice : "");
    const taken = team ? team.Seats ?? null : targetID ? teams.data?.find(item => item.ID === targetID)?.MemberCount ?? null : null;
    const list = usePeopleList({eventID, slot, targetID, max, taken, sendEmails, done: !!done});
    const {listed, errors, good} = list;

    function reset() {list.reset(); setTeamChoice(""); setSendEmails(true); setFile(false); setCsvName(null); setCsvIssues([]);}
    function close() {if (busy) return; reset(); setDone(null); onClose();}

    async function readPeople(picked: File | null) {
        if (!picked) {setCsvName(null); setCsvIssues([]); return;}
        setCsvName(picked.name);
        try {
            // A file dropped before the form arrived waits for it.
            const form = await participantForm.refetch({throwOnError: true});
            const {entries, issues} = parseInviteCsv(await picked.text(), buildSchema(form.data, null, inviteColumns));
            setCsvIssues(issues);
            const read = (entries.map(entry => fromChip({email: entry.email, firstName: entry.firstName ?? "", lastName: entry.lastName ?? "", valid: true, ...(entry.fields ? {fields: entry.fields, missing: entry.missing ?? []} : {})})));
            list.setPeople(addPeople(list.people, read));
            // With nothing to fix the people stand in the list at once.
            if (!issues.length) {setFile(false); setCsvName(null);}
        } catch (failure) {
            setCsvIssues([]);
            toastFailure(failure, t("manage.participants.invite.csvFailed"));
        }
    }

    function drop(files: File[]) {
        setFile(true);
        if (peoplePicker.current) peoplePicker.current.take(files); else droppedFiles.current = files;
    }

    async function add() {
        // A participant already in the event is put in the team; everybody else is added to the event.
        const others = good.filter(person => !person.member);
        const results: InvitationResult[] = others.length ? await sendInvitations(eventID, others.map(entryOf), targetID || undefined, sendEmails) : [];
        const refused = new Map<string, string>();
        for (const person of good.filter(item => item.member)) {
            try {await changeManageTeamMember(eventID, targetID, person.userID!, "add");}
            catch (failure) {refused.set(person.key, apiErrorText(failure, t("manage.add.issue.failed")));}
        }
        const of = (person: AddPerson) => results.find(result => answersTo(person, result));
        const failed = good.filter(person => of(person)?.Code || refused.has(person.key));
        const added = good.filter(person => !failed.includes(person));
        const waiting = added.filter(person => of(person)?.Pending);
        const skipped = results.filter(result => !result.Code && result.Skipped).length;
        if (skipped) toast(t("manage.participants.invite.sentSkipped", {sent: added.length, skipped}));
        setDone({title: t("manage.add.done.title", {count: added.length}), groups: [
            ...group(t("manage.add.done.waiting", {count: waiting.length}), rowsOf(waiting)),
            ...group(t("manage.add.done.added", {count: added.length - waiting.length}), rowsOf(added.filter(person => !waiting.includes(person)))),
            ...group(t("manage.add.done.failed", {count: listed.length - added.length}), [
                ...failed.map(person => ({key: person.key, label: personLabel(person), reason: refused.get(person.key) ?? t(`manage.add.issue.${of(person)!.Code}`)})),
                ...listed.filter(person => errors[person.key]).map(person => ({key: person.key, label: personLabel(person), reason: errors[person.key]})),
            ]),
        ]});
        // The list behind reloads on its own: «Готово» must answer meanwhile.
        if (added.length) void onAdded().catch(failure => toastFailure(failure, t("manage.participants.refreshFailed")));
        list.reset();
    }

    const canSubmit = !busy && good.length > 0 && listed.length <= addLimit;
    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (!canSubmit) return;
        setBusy(true);
        list.stopCheck();
        try {await add();}
        catch (failure) {toastFailure(failure, apiErrorText(failure, t("manage.participants.invite.sendFailed")));}
        finally {setBusy(false);}
    }

    if (done) return <DoneView done={done} onMore={() => {reset(); setDone(null);}} onClose={close} />;
    const counter = max === null || taken === null ? t("manage.add.limit", {limit: addLimit}) : t("manage.add.count", {count: taken + good.length, max});
    const schema = () => buildSchema(participantForm.data, null, inviteColumns);

    return <ManageDialog open onOpenChange={next => {if (!next) close();}} size="md"
        title={team ? t("manage.teams.invite.title") : t("manage.add.titlePeople")} subject={team?.Name}
        onSubmit={submit}
        fileDrop={team ? undefined : {label: t("manage.invites.csv.dropOverlay"), onDrop: drop, disabled: busy}}
        footer={<><button className="ib-btn" type="button" disabled={busy} onClick={close}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="submit" disabled={!canSubmit} busy={busy} busyLabel={t("common.busy.adding")}>{good.length ? tPlural("manage.add.submit", good.length) : t("manage.add.submitNone")}</EventButton></>}>
        <div className="add-window">
            {file ? <>
                <CsvField label={t("manage.teams.batch.csv")} columns={inviteColumns} required={["email"]} header={templateHeader(schema(), "invite")} fieldLines={fieldHelp(schema())}
                    examples={[[t("manage.invites.template.email"), t("manage.invites.template.firstName"), t("manage.invites.template.lastName"), ...exampleRow(schema().participant, true)]]}
                    templateName={t("manage.invites.template.inviteFile")} pickerRef={attachPeoplePicker} fileName={csvName} onFile={picked => void readPeople(picked)} issues={csvIssues} disabled={busy || participantForm.isError} templateDisabled={participantForm.isPending} />
                {participantForm.isError && <EventLoadError compact message={t("manage.invites.csv.formsFailed")} error={participantForm.error} onRetry={() => void participantForm.refetch()} />}
                <button type="button" className="add-link" disabled={busy} onClick={() => setFile(false)}>{t("manage.add.manual")}</button>
            </> : <PeopleSection id={`${id}-people`} list={list} slot={slot} label={t("manage.add.people")} help={<ManageFieldHelp title={t("manage.add.people")} help={t("manage.add.peopleHelp")} />} counter={counter} sendEmails={sendEmails} disabled={busy} full={max !== null && taken !== null && taken + good.length >= max}>
                {listed.length > addLimit && <p className="ib-field__error" role="alert">{t("manage.participants.invite.limit")}</p>}
                <MissingFieldsSummary rows={good.filter(person => person.missing).map(person => ({name: personLabel(person), missing: person.missing ?? []}))} />
                {!team && <CsvLink label={t("manage.add.csvLink")} disabled={busy} onClick={() => setFile(true)} />}
            </PeopleSection>}
            {choosesTeam && <div className="ib-field"><span className="ib-field__label">{t("manage.add.team")}</span>
                <EventSelect ariaLabel={t("manage.add.team")} value={teamChoice} placeholder={t("manage.add.noTeam")} disabled={busy} options={[{value: "", label: t("manage.add.noTeam")}, ...(teams.data ?? []).map(item => ({value: item.ID, label: item.Name}))]} onValueChange={setTeamChoice} />
            </div>}
            {/* Asked only once there is somebody to write to. */}
            {good.some(person => !person.member) && <EventCheckbox checked={sendEmails} onCheckedChange={setSendEmails} disabled={busy} label={t("manage.invites.sendEmails")} />}
        </div>
    </ManageDialog>;
}
