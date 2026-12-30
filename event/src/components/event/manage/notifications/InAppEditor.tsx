"use client";

import {InAppFields, type TextLang} from "@ui/templates/editor/InAppFields";
import type {VariableDef} from "@ui/templates/editor/variableUtils";
import type {ManageInAppTemplateInput} from "@/api/manageNotifications";
import {inAppFieldErrors} from "./inAppValidation";

// The shared form of an on-site template, checked by the Event's rules.
export function InAppEditor({draft, textLang, onTextLang, disabled, variables, onChange}: {
    draft: ManageInAppTemplateInput; textLang: TextLang; onTextLang: (lang: TextLang) => void; disabled: boolean; variables: VariableDef[]; onChange: (draft: ManageInAppTemplateInput) => void;
}) {
    const errors = disabled ? undefined : inAppFieldErrors(draft);
    return <InAppFields value={draft} onChange={patch => onChange({...draft, ...patch})} textLang={textLang} onTextLang={onTextLang}
        disabled={disabled} variables={variables} errors={errors} languagesElsewhere/>;
}
