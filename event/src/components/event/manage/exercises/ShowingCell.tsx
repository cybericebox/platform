"use client";

import {ChevronDown} from "lucide-react";
import {HoverTooltip} from "@ui/controls/hover-tooltip";
import {SELECT_TRIGGER} from "@ui/controls/select-menu";
import {useT} from "@/i18n/useT";
import {cn} from "@/utils/cn";
import {SHOWING, showingShort, showingText, type Showing} from "./showingModel";

/** When a module shows: for a manager a value that looks like a list field and opens the window «when to show». */
export function ShowingCell({showing, name, inPart, canManage, onOpen}: {showing: Showing; name: string; inPart: boolean; canManage: boolean; onOpen: () => void}) {
    const t = useT()
    const short = showingShort(showing);
    const warn = showing.OpenMode === SHOWING.notChosen ? "is-warn" : undefined;
    if (!canManage) return <span className={warn}>{short}</span>;
    return <HoverTooltip text={showingText(showing, inPart)}><button type="button" className={cn(SELECT_TRIGGER, "event-showing-cell", warn)} aria-label={t("manage.exercises.row.showing", {name, showing: short})} onClick={onOpen}>
        <span>{short}</span><ChevronDown aria-hidden="true" className="ml-2 h-4 w-4 shrink-0 opacity-60" />
    </button></HoverTooltip>;
}
