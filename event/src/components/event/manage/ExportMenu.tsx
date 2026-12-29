"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {useState} from "react";
import {Download} from "lucide-react";
import {saveCsv} from "@host/lib/csv";
import {PageMenu, type PageMenuItem} from "@ui/page/PageMenu";
import type {ColumnDef, IndexList} from "@ui/table/useIndexList";
import {EventButton} from "@/components/ui/EventButton";
import {toastFailure} from "@/components/ui/toastApiError";
import {useT} from "@/i18n/useT";
import {useCanExport, useExportGate} from "./managerContext";

/**
 * The «⋯» of a table page: the export first, then whatever else the page can do. While a file is being made the head
 * says so beside it.
 */
export function ExportMenu({run, disabled = false, items = []}: {run: () => Promise<unknown>; disabled?: boolean; items?: PageMenuItem[]}) {
    const t = useT();
    const canExport = useCanExport();
    const gate = useExportGate();
    const [busy, setBusy] = useState(false);
    async function download() {
        setBusy(true);
        try {await run(); downloadedToast(t);}
        catch (failure) {toastFailure(failure, t("manage.analytics.exportFailed"));}
        finally {setBusy(false);}
    }
    const exportItem: PageMenuItem = {key: "export", label: t("ui.pageMenu.export"), icon: Download, disabled: disabled || busy, onSelect: gate(() => void download())};
    return <>
        {busy && <EventButton className="ib-btn" type="button" disabled busy busyLabel={t("ui.busy.exporting")}>{t("ui.pageMenu.export")}</EventButton>}
        <PageMenu label={t("manage.violations.more")} items={[...(canExport ? [exportItem] : []), ...items]} />
    </>;
}

/** Writes every row the search and the filters find, with the columns that have a text. */
export async function saveList<Row>(list: IndexList<Row>, columns: readonly ColumnDef<Row>[], name: string): Promise<void> {
    const shown = columns.filter(column => column.text);
    const rows = await list.allRows();
    saveCsv([shown.map(column => column.label), ...rows.map(row => shown.map(column => column.text!(row)))], `${name}.csv`);
}
