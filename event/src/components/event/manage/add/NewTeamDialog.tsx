"use client";

import {useId, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {Wizard, type WizardStep} from "@ui/controls/wizard";
import {apiErrorText} from "@/api/apiErrors";
import {uploadManageAnswerFile} from "@/api/answerFiles";
import {getManageConfig} from "@/api/manage";
import {createManageTeams} from "@/api/manageInvites";
import {loadTeams} from "@/api/managePeople";
import {getManageTeamFields} from "@/api/manageTeamFields";
import type {ParticipantAnswers} from "@/api/participantForm";
import {collectFormAnswers, FormQuestions} from "@/components/event/ParticipantFormFields";
import {serverFieldErrors} from "@/components/event/answerErrors";
import {isFormField} from "@/components/event/manage/participantFormEditor";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";
import {tPlural} from "@/i18n/t";
import {useHasKey} from "../managerContext";
import {entryOf, personLabel} from "./addModel";
import {DoneView, group, rowsOf, type Done} from "./DoneView";
import {CsvLink, PeopleSection} from "./PeopleSection";
import {TeamCsvFields, teamBatch, useTeamCsv} from "./TeamCsv";
import {usePeopleList} from "./usePeopleList";
import "./add.css";

// «Нова команда» step by step: the team (its name and extra fields), then its people. Without extra fields it is one
// screen. Many teams come from a CSV file.
export function NewTeamDialog({eventID, onClose, onAdded}: {eventID: string; onClose: () => void; onAdded: () => Promise<void>}) {
    const t = useT()
    const id = useId();
    const has = useHasKey();
    const [file, setFile] = useState(false);
    const [name, setName] = useSessionDraftState("create-team-name", "", {open: true});
    const [answers, setAnswers] = useSessionDraftState<ParticipantAnswers>("create-team-fieldAnswers", {}, {open: true});
    const [sendEmails, setSendEmails] = useState(true);
    const [busy, setBusy] = useState(false);
    const [done, setDone] = useState<Done | null>(null);
    // Nothing is red before the person tried to go on from that step.
    const [tried, setTried] = useState<{team?: boolean; people?: boolean; csv?: boolean}>({});

    const config = useQuery({queryKey: ["event-management-config", eventID], queryFn: () => getManageConfig(eventID), enabled: has("event.settings.read"), retry: false, refetchOnWindowFocus: false});
    const max = config.data?.MaxTeamSize || null;
    const min = config.data?.MinTeamSize ?? (max ? Math.min(2, max) : null);
    const fields = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), refetchOnWindowFocus: false});
    const teams = useQuery({queryKey: ["event-people", eventID, "team-options"], queryFn: () => loadTeams(eventID), retry: false, refetchOnWindowFocus: false});
    const teamCsv = useTeamCsv(eventID, sendEmails, setBusy, file);
    const trimmed = name.trim();
    const list = usePeopleList({eventID, slot: "create-team", newTeam: {name}, max, taken: 0, sendEmails, done: !!done});
    const {listed, errors, good, captain, checked} = list;

    // The fields of organisers are filled later, in the panel of the team.
    const form = fields.data?.Enabled ? {...fields.data, Document: {blocks: fields.data.Document.blocks.filter(block => !isFormField(block) || !block.staffOnly)}} : null;
    const asksFields = !!form?.Document.blocks.some(isFormField);
    const collected = collectFormAnswers(form, answers);

    const exists = trimmed.length >= 3 && !!teams.data?.some(item => item.Name.trim().toLocaleLowerCase() === trimmed.toLocaleLowerCase());
    const nameIssue = exists ? "team_exists" : trimmed.length >= 3 ? checked.team.find(issue => issue.Code === "team_exists" || issue.Code === "team_name")?.Code : tried.team || tried.people ? "team_name" : undefined;
    const fieldsRefused = checked.team.some(issue => issue.Code === "team_fields_invalid");
    // A field the server refused says so at the field.
    const refusedField = checked.team.find(issue => issue.Code === "team_fields_invalid")?.Field;
    const fieldsAnswer = refusedField ? serverFieldErrors(form?.Document.blocks, answers, {context: {field: refusedField}}) : null;
    const teamIssue = checked.team.find(issue => issue.Code === "too_many_teams");
    const short = min !== null && good.length < min;

    function reset() {list.reset(); setName(""); setAnswers({}); setSendEmails(true); setFile(false); setTried({}); teamCsv.reset();}
    function close() {reset(); setDone(null); onClose();}
    const refresh = () => void onAdded().catch(failure => toastFailure(failure, t("manage.participants.refreshFailed")));

    function checkTeam() {
        setTried(current => ({...current, team: true}));
        return trimmed.length >= 3 && !nameIssue && !collected.errors;
    }
    function checkPeople() {
        setTried(current => ({...current, people: true}));
        return good.length > 0 && !!captain && !short && !teamIssue;
    }

    async function createTeam(): Promise<string | void> {
        const lead = good.find(person => person.key === captain)!;
        const result = await createManageTeams(eventID, [{Name: trimmed, ...(lead.userID ? {CaptainUserID: lead.userID} : {CaptainEmail: lead.email}), Members: good.map(entryOf), Fields: collected.answers}], false, false, sendEmails);
        if (result.Issues.length) {
            const bad: Record<string, string> = {};
            for (const person of good) {
                const issue = result.Issues.find(item => person.userID && item.UserID ? item.UserID === person.userID : item.Email?.toLowerCase() === person.email);
                if (issue) bad[person.key] = issue.Code;
            }
            const own = result.Issues.filter(item => !item.Email && !item.UserID);
            list.setChecked({people: bad, team: own});
            return own.some(item => item.Code !== "too_many_teams") ? "team" : "people";
        }
        const waiting = good.filter(person => person.userID ? result.PendingUserIDs?.includes(person.userID) : result.PendingEmails?.includes(person.email));
        const silent = good.filter(person => person.userID ? result.NotSentUserIDs?.includes(person.userID) : result.NotSent.includes(person.email));
        setDone({title: t("manage.add.done.teamTitle", {name: trimmed}), groups: [
            ...group(t("manage.add.done.waiting", {count: waiting.length}), rowsOf(waiting)),
            ...group(t("manage.add.done.team", {count: good.length - waiting.length}), rowsOf(good.filter(person => !waiting.includes(person)))),
            ...group(t("manage.add.done.notSent", {count: silent.length}), rowsOf(silent)),
            ...group(t("manage.add.done.failed", {count: listed.length - good.length}), listed.filter(person => errors[person.key]).map(person => ({key: person.key, label: personLabel(person), reason: errors[person.key]}))),
        ]});
        refresh();
        list.reset(); setName(""); setAnswers({}); setTried({});
    }

    async function createFromFile() {
        const result = await createManageTeams(eventID, teamBatch(teamCsv.teams), false, true, sendEmails);
        if (result.Issues.length) {teamCsv.setPreview(result); return;}
        if (result.NotSent.length) toast.error(t("manage.teams.batch.notSent", {count: result.NotSent.length}));
        setDone({title: t("manage.add.done.title", {count: result.Teams.length}), note: t(sendEmails ? "manage.teams.batch.done" : "manage.teams.batch.doneSilent", {teams: result.Teams.length, assigned: result.Assigned, invited: result.Invited}), groups: []});
        refresh();
        teamCsv.reset(); setFile(false); setTried({});
    }

    async function submit(): Promise<string | void> {
        setBusy(true);
        list.stopCheck();
        try {
            return file ? await createFromFile() : await createTeam();
        } catch (failure) {
            toastFailure(failure, apiErrorText(failure, t("manage.teams.createFailed")));
        } finally {setBusy(false);}
    }

    if (done) return <DoneView done={done} onMore={() => {reset(); setDone(null);}} onClose={close} />;

    // Asked only once there is somebody to write to.
    const letters = (file ? teamCsv.teams.length > 0 : good.some(person => !person.member)) && <EventCheckbox checked={sendEmails} onCheckedChange={setSendEmails} disabled={busy} label={t("manage.invites.sendEmails")} />;
    const nameField = <div className="ib-field">
        <label className="ib-field__label" htmlFor={`${id}-name`}>{t("manage.teams.name")}<span className="ib-field__req" aria-label={t("common.required")}>*</span></label>
        <input id={`${id}-name`} className="ib-input" autoFocus value={name} onChange={event => setName(event.target.value)} maxLength={64} disabled={busy} placeholder={t("manage.teams.namePlaceholder")} aria-invalid={!!nameIssue || undefined} aria-describedby={nameIssue ? `${id}-name-error` : undefined} />
        {nameIssue && <p className="ib-field__error" id={`${id}-name-error`} role="alert">{t(`manage.teams.batch.issue.${nameIssue}`, {team: trimmed, email: ""})}</p>}
    </div>;
    const csvLink = <CsvLink label={t("manage.add.csvTeams")} disabled={busy} onClick={() => setFile(true)} />;
    const people = (extra?: React.ReactNode) => <>
        <PeopleSection id={`${id}-people`} list={list} slot="create-team" label={t("manage.teams.batch.members")} sendEmails={sendEmails} disabled={busy} captain full={max !== null && good.length >= max}
            counter={max === null ? "" : min !== null ? t("manage.add.countMin", {count: good.length, max, min}) : t("manage.add.count", {count: good.length, max})} short={tried.people && short}>
            {tried.people && (short || !good.length) && <p className="ib-field__error" role="alert">{t("manage.add.issue.team_too_small")}</p>}
            {extra}
        </PeopleSection>
        {teamIssue && <p className="ib-field__error" role="alert">{t("manage.teams.batch.issue.too_many_teams")}</p>}
        {letters}
    </>;

    const steps: WizardStep[] = file ? [{key: "csv", title: t("manage.add.csvTeams"), check: () => {setTried(current => ({...current, csv: true})); return teamCsv.ready;}, content: <div className="add-window">
        <TeamCsvFields csv={teamCsv} sendEmails={sendEmails} disabled={busy} />
        {tried.csv && !teamCsv.fileName && <p className="ib-field__error" role="alert">{t("manage.add.csvNeeded")}</p>}
        <button type="button" className="add-link" disabled={busy} onClick={() => setFile(false)}>{t("manage.add.manual")}</button>
        {letters}
    </div>}] : asksFields && form ? [
        {key: "team", title: t("manage.add.team"), check: checkTeam, content: <div className="add-window" key="team">
            {nameField}
            <div className="add-fields">
                <FormQuestions form={form} answers={answers} idPrefix={`${id}-field`} scope="team" upload={(key, file) => uploadManageAnswerFile(eventID, "team", key, file)} errors={fieldsAnswer ?? (tried.team ? collected.errors : undefined)}
                    onChange={next => {setAnswers(next); list.setChecked(current => ({...current, team: current.team.filter(issue => issue.Code !== "team_fields_invalid")}));}} />
            </div>
            {fieldsRefused && !fieldsAnswer && <p className="ib-field__error" role="alert">{t("manage.teams.batch.issue.team_fields_invalid", {team: trimmed, email: ""})}</p>}
            {csvLink}
        </div>},
        {key: "people", title: t("manage.add.stepPeople"), check: checkPeople, content: <div className="add-window" key="people">{people()}</div>},
    ] : [{key: "single", title: t("manage.add.team"), check: () => {const team = checkTeam(), members = checkPeople(); return team && members;}, content: <div className="add-window">
        {nameField}
        {people(csvLink)}
    </div>}];

    return <Wizard title={t("manage.add.titleTeam")} steps={steps} busy={busy} busyLabel={t("common.busy.creating")}
        dirty={!!name || !!list.people.length || Object.keys(answers).length > 0 || !!teamCsv.fileName}
        submitLabel={file ? teamCsv.teams.length > 1 ? t("manage.teams.batch.createAll", {count: teamCsv.teams.length}) : t("manage.teams.create") : good.length ? tPlural("manage.add.createTeam", good.length) : t("manage.teams.create")}
        onSubmit={submit} onClose={close} />;
}
