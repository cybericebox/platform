"use client";

import {downloadedToast} from "@/components/ui/feedback";
import {csvFileName, downloadManageCSV} from "@/api/csvDownload";
import {useT} from "@/i18n/useT";
import {useCanExport, useExportGate} from "@/components/event/manage/managerContext";
import {PageMenu} from "@/host/components/ui/page-menu";

// The export of one table of a section, in the «⋯» of its block heading. `path` is the
// API path under /manage (with its query), `name` the file name prefix.
export function CsvButton({eventID, path, name, disabled = false}: {eventID: string; path: string; name: string; disabled?: boolean}) {
    const canExport = useCanExport();
    const gate = useExportGate();
    const t = useT();
    if (!canExport) return null;
    return <PageMenu disabled={disabled} onExport={async () => {await gate(async () => {await downloadManageCSV(eventID, path, csvFileName(name)); downloadedToast(t);})();}} />;
}
