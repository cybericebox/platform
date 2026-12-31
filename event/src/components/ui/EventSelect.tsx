"use client";

import type {SignKind} from "@ui/controls/empty-sign";
import { useLang } from "@/i18n/useT"
import {SelectMenu, type SelectMenuOption} from "@ui/controls/select-menu";
import {cn} from "@/utils/cn";
import {t} from "@/i18n/t";

// The list of the event site: the shared one, with the site's default texts.
export function EventSelect({value, options, onValueChange, disabled = false, ariaLabel, placeholder = t("common.chooseValue"), className = "", emptyLabel = t("common.noOptions"), prefix, invalid = false, describedBy, searchable = false, kind}: {
    value: string; options: SelectMenuOption[]; onValueChange: (value: string) => void;
    disabled?: boolean; ariaLabel: string; placeholder?: string; className?: string;
    /** Shown inside the open menu when there is nothing to choose. */
    emptyLabel?: string;
    /** A name inside the trigger before the value («Хто: усі»), so a row of filters needs no labels beside them. */
    prefix?: string;
    /** The choice was refused: marks the trigger invalid and ties it to the text that says why (describedBy). */
    invalid?: boolean;
    describedBy?: string;
    /** A long list: the menu starts with a search field. */
    searchable?: boolean;
    /** What the list holds, for the sign of its empty state. */
    kind?: SignKind;
}) {
    useLang()
    return <SelectMenu kind={kind} value={value} options={options} onChange={onValueChange} disabled={disabled} ariaLabel={ariaLabel} placeholder={placeholder}
        className={cn("event-select", className)} menuClassName="event-select__menu" emptyLabel={emptyLabel} prefix={prefix} aria-invalid={invalid} aria-describedby={describedBy} search={searchable ? {label: t("common.search"), emptyLabel: t("common.nothingFound"), clearLabel: t("common.clearSearch")} : undefined} />;
}
