"use client";

import {useQuery, useQueryClient} from "@tanstack/react-query";
import {useCallback, useMemo, useRef} from "react";
import {createManageTeams, type BatchTeam, type BatchTeamIssue, type BatchTeamsResult} from "@/api/manageInvites";
import {getManageParticipantForm} from "@/api/manageParticipantForm";
import {getManageTeamFields} from "@/api/manageTeamFields";
import {apiErrorText} from "@/api/apiErrors";
import {EventLoadError} from "@/components/event/EventLoadError";
import {useSessionDraftState} from "@/components/event/manage/manualDraft";
import {toastFailure} from "@/components/ui/toastApiError";
import type {FilePickerHandle} from "@/components/ui/EventFilePicker";
import {useT} from "@/i18n/useT";
import {t} from "@/i18n/t";
import {CsvField} from "../invites/CsvField";
import {buildSchema, exampleRow, fieldHelp, templateHeader, type CsvSchema} from "../invites/csvFields";
import {checkText} from "@/components/event/answerCheck";
import {parseTeamCsv, teamColumns, type CsvIssue, type TeamDraft} from "../invites/inviteCsv";
import {MissingFieldsSummary} from "../invites/MissingFieldsSummary";

export const teamBatch = (teams: TeamDraft[]): BatchTeam[] => teams.map(team => ({Name: team.name, CaptainEmail: team.captainEmail, Members: team.members.map(member => ({Email: member.email, FirstName: member.firstName, LastName: member.lastName, ...(member.fields && Object.keys(member.fields).length ? {Fields: member.fields} : {})})), ...(Object.keys(team.fields).length ? {Fields: team.fields} : {})}));

// Row of the CSV the server issue points at: the member's row, else the team's first row; whole-batch issues have none.
function rowText(issue: BatchTeamIssue, teams: TeamDraft[], schema: CsvSchema): string {
    const team = teams[issue.Team];
    const column = issue.Field ? (issue.Code === "member_fields_invalid" ? schema.participant : schema.team).find(item => item.field.key === issue.Field) : undefined;
    const message = [t(`manage.teams.batch.issue.${issue.Code}`, {email: issue.Email, team: team?.name ?? ""}),
        column && t("manage.invites.csv.column", {column: column.code, reason: checkText(column.field)})].filter(Boolean).join(" ");
    const row = team ? (team.members.find(member => member.email === issue.Email)?.row ?? team.row) : null;
    return row ? t("manage.invites.csv.row", {row, message}) : message;
}

/** Many teams from a file: it is checked by the server before anything is created. */
export function useTeamCsv(eventID: string, sendEmails: boolean, setBusy: (busy: boolean) => void, open: boolean) {
    const queryClient = useQueryClient();
    const participantKey = ["event-management-participant-form", eventID];
    const teamKey = ["event-management-team-fields", eventID];
    const participantForm = useQuery({queryKey: participantKey, queryFn: () => getManageParticipantForm(eventID), enabled: open, refetchOnWindowFocus: false});
    const teamForm = useQuery({queryKey: teamKey, queryFn: () => getManageTeamFields(eventID), enabled: open, refetchOnWindowFocus: false});
    const schema = useMemo(() => buildSchema(participantForm.data, teamForm.data, teamColumns), [participantForm.data, teamForm.data]);
    const [fileName, setFileName] = useSessionDraftState<string | null>("create-team-fileName", null, {dirty: () => false});
    const [issues, setIssues] = useSessionDraftState<CsvIssue[]>("create-team-csvIssues", [], {dirty: () => false});
    const [teams, setTeams] = useSessionDraftState<TeamDraft[]>("create-team-csvTeams", [], {open});
    const [preview, setPreview] = useSessionDraftState<BatchTeamsResult | null>("create-team-preview", null, {dirty: () => false});
    const serverIssues = preview ? preview.Issues.map(issue => rowText(issue, teams, schema)) : [];
    const picker = useRef<FilePickerHandle | null>(null);
    // A file dropped before the field stands waits for it.
    const dropped = useRef<File[] | null>(null);
    const attach = useCallback((handle: FilePickerHandle | null) => {
        picker.current = handle;
        if (handle && dropped.current) {handle.take(dropped.current); dropped.current = null;}
    }, []);
    const drop = (files: File[]) => {if (picker.current) picker.current.take(files); else dropped.current = files;};
    const reset = () => {setFileName(null); setIssues([]); setTeams([]); setPreview(null);};

    async function read(file: File | null) {
        setPreview(null);
        if (!file) {setFileName(null); setIssues([]); setTeams([]); return;}
        setFileName(file.name);
        let parsed: ReturnType<typeof parseTeamCsv>;
        try {
            const [participant, team] = await Promise.all([
                queryClient.ensureQueryData({queryKey: participantKey, queryFn: () => getManageParticipantForm(eventID)}),
                queryClient.ensureQueryData({queryKey: teamKey, queryFn: () => getManageTeamFields(eventID)}),
            ]);
            parsed = parseTeamCsv(await file.text(), buildSchema(participant, team, teamColumns));
        } catch (error) {toastFailure(error, t("manage.participants.invite.csvFailed")); return;}
        setIssues(parsed.issues);
        setTeams(parsed.teams);
        if (parsed.issues.length || parsed.teams.length === 0) return;
        setBusy(true);
        try {setPreview(await createManageTeams(eventID, teamBatch(parsed.teams), true, true, sendEmails));}
        catch (error) {toastFailure(error, apiErrorText(error, t("manage.teams.batch.previewFailed")));}
        finally {setBusy(false);}
    }

    const ready = !!preview && preview.Issues.length === 0 && issues.length === 0;
    return {teams, ready, preview, setPreview, issues, serverIssues, fileName, read, drop, reset, attach, schema, participantForm, teamForm};
}

export function TeamCsvFields({csv, sendEmails, disabled}: {csv: ReturnType<typeof useTeamCsv>; sendEmails: boolean; disabled: boolean}) {
    const t = useT()
    const {schema, participantForm, teamForm, teams, preview} = csv;
    const failed = participantForm.isError || teamForm.isError;
    const people = teams.reduce((sum, team) => sum + team.members.length, 0);
    return <>
        <CsvField label={t("manage.teams.batch.csv")} columns={teamColumns} required={["team", "email", "captain"]} header={templateHeader(schema, "team")} fieldLines={fieldHelp(schema)} notes={{captain: t("manage.invites.csv.captainNote")}}
            examples={[
                [t("manage.invites.template.team"), ...exampleRow(schema.team, true), t("manage.invites.template.email"), t("manage.invites.template.firstName"), t("manage.invites.template.lastName"), t("manage.invites.template.captain"), ...exampleRow(schema.participant, true)],
                [t("manage.invites.template.team"), ...exampleRow(schema.team, false), t("manage.invites.template.email2"), t("manage.invites.template.firstName2"), t("manage.invites.template.lastName2"), "", ...exampleRow(schema.participant, true)],
            ]}
            templateName={t("manage.invites.template.teamFile")} pickerRef={csv.attach} fileName={csv.fileName} onFile={file => void csv.read(file)} issues={csv.issues} serverIssues={csv.serverIssues} disabled={disabled || failed} templateDisabled={participantForm.isPending || teamForm.isPending} />
        {failed && <EventLoadError compact message={t("manage.invites.csv.formsFailed")} error={participantForm.error ?? teamForm.error} onRetry={() => {void participantForm.refetch(); void teamForm.refetch();}} />}
        {preview && preview.Issues.length === 0 && <p className="event-modal__summary" role="status">{t(sendEmails ? "manage.teams.batch.preview" : "manage.teams.batch.previewSilent", {teams: teams.length, people, invites: preview.Invited})}</p>}
        {preview && preview.Issues.length === 0 && <section className="add-group"><ul>{teams.map(team => <li key={team.name}>{t("manage.add.csvTeam", {name: team.name, count: team.members.length})}</li>)}</ul></section>}
        {preview && preview.Issues.length === 0 && <MissingFieldsSummary rows={[...teams.map(team => ({name: team.name, missing: team.missing})), ...teams.flatMap(team => team.members.map(member => ({name: member.email, missing: member.missing ?? []})))]} />}
    </>;
}
