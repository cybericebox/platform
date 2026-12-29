"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import type {ContentValue} from "@/types/eventContent";
import {insertableContentVariable, type ContentVariableDefinition} from "@/components/event/content/variableCatalog";
import {type ContentRichText} from "@/components/event/content/richTextState";
import {EventSelect} from "@/components/ui/EventSelect";
import {FieldLabel} from "./FieldLabel";
import {EventRichTextEditor} from "./EventLexicalEditor";
import {useEventLinkOptions} from "./useEventLinkOptions";

function validLink(value: string) {
    if (!value || /[\\\r\n\t]/.test(value) || value.startsWith("//")) return false;
    if (value.startsWith("/") || value.startsWith("#")) return true;
    try {const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password;} catch {return false;}
}

export function EventRichTextField({eventID, label, value, required = true, error, disabled, catalog, values, dateDisplays, onChange, minimal = false, lists = true, bare = false, toolbarHost, placeholder, compact}: {
    compact?: boolean;
    toolbarHost?: HTMLElement | null;
    placeholder?: string;
    // No label and no help: the editor stands in the page itself, in place of the text.
    bare?: boolean;
    minimal?: boolean;
    lists?: boolean;
    eventID: string;
    label: string;
    value: ContentRichText;
    required?: boolean;
    error?: string;
    disabled?: boolean;
    catalog: ContentVariableDefinition[];
    values: Record<string, ContentValue>;
    dateDisplays?: Record<string, {format: "date-time" | "date" | "time" | "short" | "custom"; pattern?: string}>;
    onChange: (value: ContentRichText) => void;
}) {
    const t = useT()
    const {options, pagesError} = useEventLinkOptions(eventID, values);
    const [insertLink, setInsertLink] = useState<((href: string) => void) | null>(null);
    const [linkPreset, setLinkPreset] = useState("custom");
    const [href, setHref] = useState("");
    const selectedHref = linkPreset === "custom" ? href.trim() : linkPreset;
    return <div className={`event-manage-field event-rich-text-field${minimal ? " event-rich-text-field--minimal" : ""}`}>
        {!bare && <FieldLabel label={label} required={required} help={minimal ? undefined : t("manage.editor.richTextHelp")} />}
        <div className={error ? "is-invalid" : ""}>
            <EventRichTextEditor value={value} onChange={onChange} variables={catalog.filter(insertableContentVariable)} values={values} dateDisplays={dateDisplays} disabled={disabled} ariaLabel={label} toolbarHost={toolbarHost} compact={compact} placeholder={placeholder} minimal={minimal} lists={lists}
                onEditLink={insert => {setInsertLink(() => insert); setLinkPreset("custom"); setHref("");}} />
        </div>
        {insertLink && <div className="event-rich-text-field__link">
            <EventSelect ariaLabel={t("manage.editor.linkPage")} value={linkPreset} options={[...options, {value: "custom", label: t("manage.editor.customAddress")}]} onValueChange={setLinkPreset} />
            {linkPreset === "custom" && <input className="event-manage-input" aria-label={t("manage.editor.linkAddress")} placeholder={t("manage.editor.linkPlaceholder")} value={href} onChange={event => setHref(event.target.value)} onKeyDown={event => {if (event.key === "Enter" && validLink(selectedHref)) {event.preventDefault(); insertLink(selectedHref); setInsertLink(null);}}} />}
            <button type="button" className="ib-btn ib-btn--sm" disabled={!validLink(selectedHref)} onClick={() => {insertLink(selectedHref); setInsertLink(null);}}>{t("common.add")}</button>
            <button type="button" className="ib-btn ib-btn--sm" onClick={() => setInsertLink(null)}>{t("common.cancel")}</button>
            {pagesError && <small>{t("manage.editor.pagesFailed")}</small>}
        </div>}
        {error && <p className="event-content-editor__field-error" role="alert">{error}</p>}
    </div>;
}
