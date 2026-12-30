"use client";

import {downloadedToast} from "@/components/ui/feedback";
import { useT } from "@/i18n/useT"
import {useId, useImperativeHandle, useState, type Ref} from "react";
import {t} from "@/i18n/t";
import {UploadField} from "@ui/controls/upload-field";
import type {FilePickerHandle} from "@/components/ui/EventFilePicker";
import {HelpTooltip} from "./HelpTooltip";
import {csvTemplate, type CsvIssue} from "./inviteCsv";
import "./invites.css";

export function csvIssueText(issue: CsvIssue): string {
    const message = t(`manage.invites.csv.issue.${issue.code}`, {column: issue.column ?? "", value: issue.value ?? "", reason: issue.reason ?? ""});
    return t("manage.invites.csv.row", {row: issue.row, message});
}

function download(fileName: string, content: string) {
    const url = URL.createObjectURL(new Blob([content], {type: "text/csv;charset=utf-8"}));
    const link = document.createElement("a");
    link.href = url;
    link.download = fileName;
    link.click();
    URL.revokeObjectURL(url);
}

// CSV upload field: the whole frame takes the file, «?» says what the file must hold, the template stands on the label
// line, and the parse issues are listed with their rows.
export function CsvField({label, columns, required, header = columns, fieldLines = [], notes = {}, examples, templateName, fileName, onFile, issues, serverIssues = [], disabled = false, templateDisabled = false, pickerRef}: {
    label: string;
    // The fixed columns, listed in the (?) help.
    columns: readonly string[];
    required: readonly string[];
    // The template header when it differs from `columns`: it also carries the
    // form-field columns, required ones marked with «*».
    header?: readonly string[];
    // One help line per form-field column (csvFields.fieldHelp).
    fieldLines?: readonly string[];
    /** What a column takes, said in its line of the help. */
    notes?: Record<string, string>;
    examples: ReadonlyArray<readonly string[]>;
    templateName: string;
    fileName: string | null;
    onFile: (file: File | null) => void;
    issues: CsvIssue[];
    serverIssues?: string[];
    disabled?: boolean;
    // The template waits for the forms its columns come from.
    templateDisabled?: boolean;
    // The dialog's whole-body drop passes files through the picker's checks.
    pickerRef?: Ref<FilePickerHandle>;
}) {
    const t = useT()
    const id = useId();
    const [wrong, setWrong] = useState(false);
    // A file that came another way (dropped on the window) takes the refusal away.
    if (fileName && wrong) setWrong(false);
    const take = (file: File) => {
        if (!/\.csv$/i.test(file.name) && file.type !== "text/csv") {setWrong(true); onFile(null); return;}
        setWrong(false);
        onFile(file);
    };
    // A file dropped anywhere on the dialog passes the same check as one dropped here.
    useImperativeHandle(pickerRef, () => ({take: (files: File[]) => {if (files[0] && !disabled) take(files[0]);}}));
    const line = (column: string) => `• ${required.includes(column) ? t("manage.invites.csv.columnRequired", {column}) : column}${notes[column] ? `: ${notes[column]}` : ""}`;
    const help = [t("manage.invites.csv.columnsIntro"), ...columns.map(line), ...fieldLines, ...(fieldLines.length ? [t("manage.invites.csv.fieldsNote")] : []), t("manage.invites.csv.columnsNote"), t("manage.invites.csv.dropAnywhere")].join("\n");
    return <div className="ib-field event-csv-field">
        <UploadField id={id} shape="wide" title={label} prompt={t("manage.invites.csv.prompt")} chosen={fileName} accept=".csv,text/csv" disabled={disabled}
            error={wrong ? t("manage.invites.csv.wrongFormat") : undefined}
            help={<HelpTooltip label={t("manage.invites.csv.columnsLabel")} text={help} />}
            aside={<button className="ib-link ib-link--standalone event-csv-template" type="button" disabled={templateDisabled} onClick={() => {download(templateName, csvTemplate(header, examples)); downloadedToast(t);}}>{t("manage.invites.csv.template")}</button>}
            onSelect={take} />
        {issues.length > 0 && <ul className="event-modal__issues" id={`${id}-issues`} role="alert">{issues.slice(0, 50).map((issue, index) => <li key={index}>{csvIssueText(issue)}</li>)}{issues.length > 50 && <li>{t("manage.invites.csv.more", {count: issues.length - 50})}</li>}</ul>}
        {serverIssues.length > 0 && <ul className="event-modal__issues" id={`${id}-server-issues`} role="alert">{serverIssues.map((message, index) => <li key={index}>{message}</li>)}</ul>}
    </div>;
}
