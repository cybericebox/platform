"use client";

import { useT } from "@/i18n/useT"
import {useSessionDraftState} from "@/components/event/manage/manualDraft";

import {useCallback, useId, useMemo, useRef, useState, type FormEvent} from "react";
import {useQuery, useQueryClient} from "@tanstack/react-query";
import {toast} from "react-hot-toast";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/api/apiErrors";
import {createManageTeams, type BatchTeam, type BatchTeamIssue, type BatchTeamsResult} from "@/api/manageInvites";
import {getManageParticipants} from "@/api/manageParticipants";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import type {ParticipantAnswers} from "@/api/participantForm";
import {TeamFieldsInputs} from "@/components/event/TeamFieldsInputs";
import {EventButton} from "@/components/ui/EventButton";
import {EventCheckbox} from "@/components/ui/EventCheckbox";
import {EventSelect} from "@/components/ui/EventSelect";
import {EventLoadError} from "@/components/event/EventLoadError";
import {t} from "@/i18n/t";
import {CsvField} from "./invites/CsvField";
import type {FilePickerHandle} from "@/components/ui/EventFilePicker";
import {EmailChipsInput} from "./invites/EmailChipsInput";
import {ManageDialog} from "./invites/ManageDialog";
import {addChips, chipName, validChips, type EmailChip} from "./invites/emailChips";
import {MissingFieldsSummary} from "./invites/MissingFieldsSummary";
import {buildSchema, exampleRow, fieldHelp, templateHeader} from "./invites/csvFields";
import {parseTeamCsv, teamColumns, type CsvIssue, type TeamDraft} from "./invites/inviteCsv";
import {invitationLimit} from "./InviteParticipantsDialog";

type Mode = "manual" | "csv";

function issueMessage(issue: BatchTeamIssue, teamName: string): string {
    return t(`manage.teams.batch.issue.${issue.Code}`, {email: issue.Email, team: teamName});
}

// Row of the CSV the server issue points at: the member's row, else the
// team's first row; whole-batch issues have none.
function csvIssueText(issue: BatchTeamIssue, teams: TeamDraft[]): string {
    const team = teams[issue.Team];
    const message = issueMessage(issue, team?.name ?? "");
    const row = team ? (team.members.find(member => member.email === issue.Email)?.row ?? team.row) : null;
    return row ? t("manage.invites.csv.row", {row, message}) : message;
}

function failure(error: unknown, fallback: string): string {
    return apiErrorText(error, fallback);
}

function doneText(result: BatchTeamsResult, sendEmails: boolean): string {
    if (!sendEmails) return t("manage.teams.batch.doneSilent", {teams: result.Teams.length, assigned: result.Assigned, invited: result.Invited});
    return t("manage.teams.batch.done", {teams: result.Teams.length, assigned: result.Assigned, invited: result.Invited});
}

// “Create team”: one team by hand (members as chips, existing
// participants can be picked) or many from a CSV (team, email, first_name,
// last_name, captain). Members join at once; people who are not participants
// yet are invited and stay “awaiting confirmation” until they accept.
export function CreateTeamDialog({eventID, open, onOpenChange, onCreated}: {
    eventID: string;
    open: boolean;
    onOpenChange: (open: boolean) => void;
    onCreated: () => Promise<void>;
}) {
    const t = useT()
    const id = useId();
    const [mode, setMode] = useSessionDraftState<Mode>("create-team-mode", "manual", {dirty: () => false});
    const csvPicker = useRef<FilePickerHandle | null>(null);
    // A CSV dropped in manual mode waits here until the CSV field mounts.
    const droppedCsv = useRef<File[] | null>(null);
    const attachCsvPicker = useCallback((handle: FilePickerHandle | null) => {
        csvPicker.current = handle;
        if (handle && droppedCsv.current) {handle.take(droppedCsv.current); droppedCsv.current = null;}
    }, []);

    // A file dropped anywhere on the dialog goes to the CSV field, switching to it.
    function dropCsv(files: File[]) {
        if (mode === "csv") {csvPicker.current?.take(files); return;}
        droppedCsv.current = files;
        setMode("csv"); setServerIssues([]); setManualIssues([]);
    }
    const [name, setName] = useSessionDraftState("create-team-name", "");
    const [chips, setChips] = useSessionDraftState<EmailChip[]>("create-team-chips", []);
    const [captain, setCaptain] = useSessionDraftState("create-team-captain", "");
    const [pick, setPick] = useState("");
    const [fieldAnswers, setFieldAnswers] = useSessionDraftState<ParticipantAnswers>("create-team-fieldAnswers", {});
    const [fileName, setFileName] = useSessionDraftState<string | null>("create-team-fileName", null, {dirty: () => false});
    const [csvIssues, setCsvIssues] = useSessionDraftState<CsvIssue[]>("create-team-csvIssues", [], {dirty: () => false});
    const [csvTeams, setCsvTeams] = useSessionDraftState<TeamDraft[]>("create-team-csvTeams", []);
    const [preview, setPreview] = useSessionDraftState<BatchTeamsResult | null>("create-team-preview", null, {dirty: () => false});
    const [serverIssues, setServerIssues] = useState<string[]>([]);
    const [manualIssues, setManualIssues] = useState<BatchTeamIssue[]>([]);
    const issueField = (code: string) => code === "team_name" || code === "team_exists" ? "name" : code === "captain_invalid" ? "captain" : code === "team_fields_invalid" ? "fields" : ["team_too_small", "team_too_large", "too_many_people", "email_invalid", "email_repeated", "already_in_team", "already_participant", "account_unavailable", "staff_cannot_participate", "member_fields_invalid"].includes(code) ? "members" : null;
    const fieldIssues = (field: string) => manualIssues.filter(issue => issueField(issue.Code) === field);
    const fieldIssue = (field: string) => fieldIssues(field).length > 0 && <ul className="event-modal__issues" id={`${id}-${field}-server-error`} role="alert">{fieldIssues(field).map((issue, index) => <li key={index}>{issueMessage(issue, name.trim())}</li>)}</ul>;
    const fieldProps = (field: string) => ({"aria-invalid": fieldIssues(field).length > 0 || undefined, "aria-describedby": fieldIssues(field).length > 0 ? `${id}-${field}-server-error` : undefined});
    const [busy, setBusy] = useState(false);
    // One-time choice of this add only: never stored, on again whenever the dialog closes.
    const [sendEmails, setSendEmails] = useState(true);
    const fieldsQuery = useQuery({queryKey: ["event-management-team-fields", eventID], queryFn: () => getManageTeamFields(eventID), enabled: open, refetchOnWindowFocus: false});
    // The CSV carries the team and participant form fields: the template follows the forms as they are now.
    const queryClient = useQueryClient();
    const participantFormKey = ["event-management-participant-form", eventID];
    const teamFieldsKey = ["event-management-team-fields", eventID];
    const participantFormQuery = useQuery({queryKey: participantFormKey, queryFn: () => getManageParticipantForm(eventID), enabled: open && mode === "csv", refetchOnWindowFocus: false});
    const schema = useMemo(() => buildSchema(participantFormQuery.data, fieldsQuery.data, teamColumns), [participantFormQuery.data, fieldsQuery.data]);
    const participantsQuery = useQuery({
        queryKey: ["event-management-team-dialog-participants", eventID],
        queryFn: () => getManageParticipants(eventID, {kind: "participants"}, null, 100),
        enabled: open && mode === "manual", refetchOnWindowFocus: false,
    });
    const members = validChips(chips);
    const invalidCount = chips.length - members.length;
    const chosen = new Set(chips.map(chip => chip.email));
    const available = (participantsQuery.data?.Items ?? []).filter(person => !person.TeamID && person.Email && !chosen.has(person.Email.toLowerCase()));
    const captainValue = members.some(chip => chip.email === captain) ? captain : "";
    const people = csvTeams.reduce((sum, team) => sum + team.members.length, 0);
    const canCreateManual = !busy && name.trim().length >= 3 && members.length > 0 && invalidCount === 0 && !!captainValue && members.length <= invitationLimit;
    const canCreateCsv = !busy && !!preview && preview.Issues.length === 0 && csvIssues.length === 0;

    function reset() {
        setMode("manual"); setName(""); setChips([]); setCaptain(""); setPick(""); setFieldAnswers({});
        setFileName(null); setCsvIssues([]); setCsvTeams([]); setPreview(null); setServerIssues([]); setManualIssues([]); setSendEmails(true);
    }

    function close() {
        if (busy) return;
        setSendEmails(true);
        onOpenChange(false);
    }

    function addParticipant(userID: string) {
        const person = available.find(item => item.UserID === userID);
        setPick("");
        if (person) setChips(current => addChips(current, [{email: person.Email, firstName: person.Name}]));
    }

    async function readFile(file: File | null) {
        setPreview(null); setServerIssues([]); setManualIssues([]);
        if (!file) {setFileName(null); setCsvIssues([]); setCsvTeams([]); return;}
        setFileName(file.name);
        let parsed: ReturnType<typeof parseTeamCsv>;
        try {
            // A file dropped before the forms arrived waits for them.
            const [participantForm, teamForm] = await Promise.all([
                queryClient.ensureQueryData({queryKey: participantFormKey, queryFn: () => getManageParticipantForm(eventID)}),
                queryClient.ensureQueryData({queryKey: teamFieldsKey, queryFn: () => getManageTeamFields(eventID)}),
            ]);
            parsed = parseTeamCsv(await file.text(), buildSchema(participantForm, teamForm, teamColumns));
        }
        catch (error) {toastFailure(error, t("manage.participants.invite.csvFailed")); return;}
        setCsvIssues(parsed.issues);
        setCsvTeams(parsed.teams);
        if (parsed.issues.length || parsed.teams.length === 0) return;
        setBusy(true);
        try {
            const result = await createManageTeams(eventID, toBatch(parsed.teams), true, true, sendEmails);
            setPreview(result);
            setServerIssues(result.Issues.map(issue => csvIssueText(issue, parsed.teams)));
        } catch (error) {toastFailure(error, failure(error, t("manage.teams.batch.previewFailed")));}
        finally {setBusy(false);}
    }

    function toBatch(teams: TeamDraft[]): BatchTeam[] {
        return teams.map(team => ({Name: team.name, CaptainEmail: team.captainEmail, Members: team.members.map(member => ({Email: member.email, FirstName: member.firstName, LastName: member.lastName, ...(member.fields && Object.keys(member.fields).length ? {Fields: member.fields} : {})})), ...(Object.keys(team.fields).length ? {Fields: team.fields} : {})}));
    }

    async function submit(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        if (mode === "manual" ? !canCreateManual : !canCreateCsv) return;
        const teams: BatchTeam[] = mode === "manual"
            ? [{Name: name.trim(), CaptainEmail: captainValue, Members: members.map(chip => ({Email: chip.email, FirstName: chip.firstName, LastName: chip.lastName})), Fields: fieldAnswers}]
            : toBatch(csvTeams);
        setBusy(true);
        try {
            const result = await createManageTeams(eventID, teams, false, mode === "csv", sendEmails);
            if (result.Issues.length) {
                setPreview(mode === "csv" ? result : null);
                setManualIssues(mode === "manual" ? result.Issues : []);
                setServerIssues(result.Issues.filter(issue => mode === "csv" || !issueField(issue.Code)).map(issue => mode === "csv" ? csvIssueText(issue, csvTeams) : issueMessage(issue, name.trim())));
                return;
            }
            toast.success(doneText(result, sendEmails));
            if (result.NotSent.length) toast.error(t("manage.teams.batch.notSent", {count: result.NotSent.length}));
            try {await onCreated();} catch (error) {toastFailure(error, t("manage.teams.createdNoRefresh"));}
            reset();
            onOpenChange(false);
        } catch (error) {toastFailure(error, failure(error, t("manage.teams.createFailed")));}
        finally {setBusy(false);}
    }

    return <ManageDialog open={open} onOpenChange={next => {if (!next) close(); else onOpenChange(true);}} title={t("manage.teams.newTitle")} description={t(sendEmails ? "manage.teams.batch.description" : "manage.teams.batch.descriptionSilent")} onSubmit={submit} size="md"
        fileDrop={{label: t("manage.invites.csv.dropOverlay"), onDrop: dropCsv, disabled: busy}}
        footer={<><button className="ib-btn" type="button" disabled={busy} onClick={close}>{t("common.cancel")}</button>
            <EventButton className="ib-btn ib-btn--primary" type="submit" disabled={mode === "manual" ? !canCreateManual : !canCreateCsv} busy={busy} busyLabel={t("common.busy.creating")}>{mode === "manual" ? t("manage.teams.create") : t("manage.teams.batch.createAll", {count: csvTeams.length})}</EventButton></>}>
        <div className="ib-seg event-modal__modes" role="group" aria-label={t("manage.teams.batch.mode")}>
            <button type="button" aria-pressed={mode === "manual"} disabled={busy} onClick={() => {setMode("manual"); setServerIssues([]); setManualIssues([]);}}>{t("manage.teams.batch.modeManual")}</button>
            <button type="button" aria-pressed={mode === "csv"} disabled={busy} onClick={() => {setMode("csv"); setServerIssues([]); setManualIssues([]);}}>{t("manage.teams.batch.modeCsv")}</button>
        </div>
        {mode === "manual" ? <>
            <div className="ib-field">
                <label className="ib-field__label" htmlFor={`${id}-name`}>{t("manage.teams.name")}<span className="ib-field__req" aria-label={t("common.required")}>*</span></label>
                <input {...fieldProps("name")} id={`${id}-name`} className="ib-input" value={name} onChange={event => {setName(event.target.value); setServerIssues([]); setManualIssues([]);}} minLength={3} maxLength={64} required disabled={busy} placeholder={t("manage.teams.namePlaceholder")} />{fieldIssue("name")}
            </div>
            <div className="ib-field" role="group" aria-label={t("manage.teams.batch.members")} {...fieldProps("members")}>
                <label className="ib-field__label" htmlFor={`${id}-members`}>{t("manage.teams.batch.members")}<span className="ib-field__req" aria-label={t("common.required")}>*</span></label>
                <EmailChipsInput draftSlot="create-team-pending-email" id={`${id}-members`} chips={chips} onChange={next => {setChips(next); setServerIssues([]); setManualIssues([]);}} disabled={busy} required placeholder={t("manage.invites.chips.placeholder")} describedBy={`${id}-members-hint ${id}-members-error`} />
                <p className="ib-field__hint" id={`${id}-members-hint`}>{t("manage.teams.batch.membersHint")}</p>
                <p className="ib-field__error" id={`${id}-members-error`} role="alert">{invalidCount > 0 ? t("manage.invites.chips.invalid", {count: invalidCount}) : ""}</p>
                {fieldIssue("members")}
                {available.length > 0 && <EventSelect ariaLabel={t("manage.teams.batch.pickParticipant")} value={pick} placeholder={t("manage.teams.batch.pickParticipant")} options={available.map(person => ({value: person.UserID, label: person.Name ? `${person.Name} · ${person.Email}` : person.Email}))} onValueChange={addParticipant} disabled={busy} />}
            </div>
            <div className="ib-field" role="group" aria-label={t("manage.teams.captain")} {...fieldProps("captain")}>
                <span className="ib-field__label" id={`${id}-captain`}>{t("manage.teams.captain")}<span className="ib-field__req" aria-label={t("common.required")}>*</span></span>
                <EventSelect ariaLabel={t("manage.teams.captain")} value={captainValue} placeholder={members.length ? t("manage.teams.batch.chooseCaptain") : t("manage.teams.batch.addMembersFirst")} options={members.map(chip => ({value: chip.email, label: chipName(chip) ? `${chipName(chip)} · ${chip.email}` : chip.email}))} onValueChange={value => {setCaptain(value); setManualIssues(current => current.filter(issue => issueField(issue.Code) !== "captain"));}} disabled={busy || members.length === 0} />
                {fieldIssue("captain")}
                {sendEmails && <p className="ib-field__hint">{t("manage.teams.batch.pendingNote")}</p>}
            </div>
            {fieldsQuery.data?.Enabled && <div role="group" aria-label={t("manage.staffFields.title")} {...fieldProps("fields")}><TeamFieldsInputs form={fieldsQuery.data} answers={fieldAnswers} onChange={(key, value) => {setFieldAnswers(current => ({...current, [key]: value})); setManualIssues(current => current.filter(issue => issueField(issue.Code) !== "fields"));}} disabled={busy} />{fieldIssue("fields")}</div>}
        </> : <>
            <CsvField label={t("manage.teams.batch.csv")} columns={teamColumns} required={["team", "email", "captain"]} header={templateHeader(schema, "team")} fieldLines={fieldHelp(schema)}
                examples={[
                    [t("manage.invites.template.team"), ...exampleRow(schema.team, true), t("manage.invites.template.email"), t("manage.invites.template.firstName"), t("manage.invites.template.lastName"), t("manage.invites.template.captain"), ...exampleRow(schema.participant, true)],
                    [t("manage.invites.template.team"), ...exampleRow(schema.team, false), t("manage.invites.template.email2"), t("manage.invites.template.firstName2"), t("manage.invites.template.lastName2"), "", ...exampleRow(schema.participant, true)],
                ]}
                templateName={t("manage.invites.template.teamFile")} pickerRef={attachCsvPicker} fileName={fileName} onFile={file => void readFile(file)} issues={csvIssues} serverIssues={serverIssues} disabled={busy || participantFormQuery.isError || fieldsQuery.isError} templateDisabled={participantFormQuery.isPending || fieldsQuery.isPending} />
            {(participantFormQuery.isError || fieldsQuery.isError) && <EventLoadError compact message={t("manage.invites.csv.formsFailed")} error={participantFormQuery.error ?? fieldsQuery.error} onRetry={() => {void participantFormQuery.refetch(); void fieldsQuery.refetch();}} />}
            <p className="ib-field__hint">{t("manage.teams.batch.captainMarks")}</p>
            {preview && preview.Issues.length === 0 && <p className="event-modal__summary" role="status">{sendEmails ? t("manage.teams.batch.preview", {teams: csvTeams.length, people, invites: preview.Invited}) : t("manage.teams.batch.previewSilent", {teams: csvTeams.length, people, invites: preview.Invited})}</p>}
            {preview && preview.Issues.length === 0 && <MissingFieldsSummary rows={[...csvTeams.map(team => ({name: team.name, missing: team.missing})), ...csvTeams.flatMap(team => team.members.map(member => ({name: member.email, missing: member.missing ?? []})))]} />}
        </>}
        <EventCheckbox checked={sendEmails} onCheckedChange={setSendEmails} disabled={busy} label={t("manage.invites.sendEmails")} />
        {mode === "manual" && serverIssues.length > 0 && <ul className="event-modal__issues" role="alert">{serverIssues.map((text, index) => <li key={index}>{text}</li>)}</ul>}
    </ManageDialog>;
}
