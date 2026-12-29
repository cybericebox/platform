"use client";

import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {Copy, Pencil, Plus, Trash2} from "lucide-react";
import type {LiveScreenSummary} from "@/api/manageLive";
import {useT} from "@/i18n/useT";
import type {useLiveScreenActions} from "./useLiveScreenActions";

// Rename, duplicate, new and delete of the open screen, inside the editor's «⋯».
export function LiveScreenMenuItems({screens, max, currentID, actions}: {
    screens: LiveScreenSummary[]; max: number; currentID: string; actions: ReturnType<typeof useLiveScreenActions>;
}) {
    const t = useT()
    const current = screens.find(screen => screen.ID === currentID) ?? screens[0];
    const full = screens.length >= max;
    const busy = actions.busy !== null;
    return <>
        <DropdownMenu.Item className="ib-listbox__opt" disabled={busy} onSelect={() => actions.rename(current)}><Pencil size={16} aria-hidden="true" />{t("manage.live.screens.rename")}</DropdownMenu.Item>
        <DropdownMenu.Item className="ib-listbox__opt" disabled={busy || full} onSelect={() => actions.duplicate(current)}><Copy size={16} aria-hidden="true" />{t("manage.live.screens.duplicate")}</DropdownMenu.Item>
        <DropdownMenu.Item className="ib-listbox__opt" disabled={busy || full} onSelect={actions.create}><Plus size={16} aria-hidden="true" />{t("manage.live.screens.create")}</DropdownMenu.Item>
        {full && <p className="event-live-screens__note">{t("manage.live.screens.full", {max})}</p>}
        {screens.length > 1 && current && !current.Standard && !current.ShownToParticipants && <><DropdownMenu.Separator className="event-live-screens__separator" />
            <DropdownMenu.Item className="ib-listbox__opt event-live-screens__danger" disabled={busy} onSelect={() => actions.remove(current)}><Trash2 size={16} aria-hidden="true" />{t("manage.live.screens.delete")}</DropdownMenu.Item></>}
    </>;
}
