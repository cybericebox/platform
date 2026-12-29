"use client";

import {VersionsDialog, type TemplateVersion} from "@ui/templates/versions/VersionsDialog";
import type {DiffLine} from "@ui/templates/versions/templateDiff";
import {TemplateStatusTag} from "./TemplateStatusTag";

export type VersionRow = TemplateVersion & {lines: string[]};

// The shared versions dialog over the Event's saved versions of one template; both sides of a comparison are read from
// the list the page already has.
export function TemplateVersions({open, onOpenChange, versions, currentId, hrefFor, canManage, dirty, busy, onRestore, compare}: {
    open: boolean; onOpenChange: (open: boolean) => void; versions: VersionRow[]; currentId: string; hrefFor: (id: string) => string;
    canManage: boolean; dirty: boolean; busy: boolean; onRestore: (id: string) => Promise<boolean>;
    compare: (from: string[], to: string[]) => DiffLine[];
}) {
    const lines = (id: string) => versions.find(version => version.ID === id)?.lines ?? [];
    return <VersionsDialog open={open} onOpenChange={onOpenChange} versions={versions} currentId={currentId} hrefFor={hrefFor} canWrite={canManage} dirty={dirty} busy={busy}
        onRestore={onRestore} diff={async id => compare(lines(id), lines(currentId))} status={status => <TemplateStatusTag status={status}/>}/>;
}
