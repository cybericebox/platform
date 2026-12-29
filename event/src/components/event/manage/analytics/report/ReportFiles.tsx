"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {useId, useState, type FormEvent} from "react";
import {Download} from "lucide-react";
import {PageMenu, type PageMenuItem} from "@ui/page/PageMenu";
import {downloadReportFile, type ReportFileKind} from "@/api/manageAnalyticsReport";
import {ManageDialog} from "@/components/event/manage/invites/ManageDialog";
import {useCanExport, useExportGate} from "@/components/event/manage/managerContext";
import {EventButton} from "@/components/ui/EventButton";
import {PasswordInput} from "@/components/ui/PasswordInput";
import {toastFailure} from "@/components/ui/toastApiError";
import {apiErrorText} from "@/i18n/apiError";
import {useT} from "@/i18n/useT";

const kinds: ReportFileKind[] = ["report", "results", "archive"];
// A password of spaces only or a too long one (detail code of 22210): said beside the field.
const BAD_PASSWORD = 2210;

// The three files in «⋯»: after the finish only. Each asks for a password, empty for none.
export function ReportFiles({eventID, ready}: {eventID: string; ready: boolean}) {
    const t = useT();
    const canExport = useCanExport();
    const gate = useExportGate();
    const [kind, setKind] = useState<ReportFileKind | null>(null);
    const [password, setPassword] = useState("");
    const [busy, setBusy] = useState(false);
    const [problem, setProblem] = useState("");
    const problemID = useId();
    if (!canExport) return null;
    const close = () => {setKind(null); setPassword(""); setProblem("");};
    async function download(event: FormEvent) {
        event.preventDefault();
        if (!kind || busy) return;
        setBusy(true);
        try {await downloadReportFile(eventID, kind, password); downloadedToast(t); close();}
        catch (failure) {
            if ((failure as {code?: number}).code === BAD_PASSWORD) setProblem(apiErrorText(failure, t("manage.analytics.exportFailed")));
            else toastFailure(failure, t("manage.analytics.exportFailed"));
        }
        finally {setBusy(false);}
    }
    const items: PageMenuItem[] = kinds.map(key => ({key, icon: Download, label: t(`manage.report.file.${key}`), disabled: !ready, hint: ready ? undefined : t("manage.report.file.later"), onSelect: gate(() => setKind(key))}));
    return <>
        <PageMenu label={t("manage.violations.more")} items={items} />
        <ManageDialog open={kind !== null} onOpenChange={open => {if (!open) close();}} title={t(`manage.report.file.${kind ?? "report"}`)} onSubmit={event => void download(event)}
            footer={<><button type="button" className="ib-btn" onClick={close}>{t("common.cancel")}</button>
                <EventButton className="ib-btn ib-btn--primary" type="submit" busy={busy} busyLabel={t("ui.busy.exporting")}>{t(kind === "archive" ? "manage.report.file.exportZIP" : "manage.report.file.exportPDF")}</EventButton></>}>
            <label className="ib-field"><span className="ib-field__label">{t("manage.report.file.password")}</span>
                <PasswordInput value={password} autoComplete="new-password" placeholder={t("manage.report.file.noPassword")} aria-invalid={!!problem} aria-describedby={problem ? problemID : undefined} onChange={event => {setPassword(event.target.value); setProblem("");}} /></label>
            {problem && <p className="ib-field__error" id={problemID} role="alert">{problem}</p>}
        </ManageDialog>
    </>;
}
