"use client";

import {SelectMenu} from "@ui/controls/select-menu";
import { useT } from "@/i18n/useT"
import type {FocusEventHandler, ReactNode} from "react";

// The one required mark: the star is decoration, the screen reader hears “Required question”.
export function RequiredMark() {
    const t = useT()
    return <span className="ib-field__req"><span aria-hidden="true">*</span><span className="ib-sr"> {t("forms.field.required")}</span></span>;
}

// One question of a participant form on the DS `.ib-field`: label (or a legend when the answer is
// a group of controls: several checkboxes, a file, a date), required mark, help, the control and
// the inline error under it. `locked` disables the whole question.
export function FormQuestion({id, label, required = false, help, error, group = false, locked = false, onBlur, children}: {
    onBlur?: FocusEventHandler<HTMLElement>;
    id: string;
    label: string;
    required?: boolean;
    help?: string;
    error?: string;
    group?: boolean;
    locked?: boolean;
    children: ReactNode;
}) {
    const Root = group || locked ? "fieldset" : "div";
    const text = <>{label}{required && <RequiredMark />}</>;
    return <Root className={`ib-field event-join-question${error ? " is-invalid" : ""}`} disabled={locked || undefined} onBlur={onBlur}>
        {group ? <legend className="ib-field__label">{text}</legend> : <label className="ib-field__label" htmlFor={id}>{text}</label>}
        {help && <p className="ib-field__hint" id={`${id}-help`}>{help}</p>}
        {children}
        {error && <p className="ib-field__error" id={`${id}-error`} role="alert">{error}</p>}
    </Root>;
}

// Props every simple control of a question takes, so the wiring lives in one place.
export function questionControlProps(id: string, required: boolean, help?: string, error?: string) {
    return {
        id,
        "aria-required": required || undefined,
        "aria-invalid": error ? true as const : undefined,
        "aria-describedby": [help ? `${id}-help` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ") || undefined,
    };
}

// One of the organizer's options, from our own list; the empty one takes the answer back.
export function QuestionSelect({value, onChange, options, ...rest}: {
    value: string;
    onChange: (value: string) => void;
    options: readonly string[];
} & ReturnType<typeof questionControlProps>) {
    const t = useT()
    return <SelectMenu {...rest} value={value} onChange={onChange} className="event-select w-full" menuClassName="event-select__menu"
        options={[{value: "", label: t("common.chooseOption")}, ...options.map(option => ({value: option, label: option}))]} />;
}

// After a failed submit focus goes to the first question that shows an error.
export function focusFirstInvalid(root: ParentNode | null) {
    const field = root?.querySelector<HTMLElement>(".ib-field.is-invalid");
    const target = field?.querySelector<HTMLElement>("input,select,textarea,button") ?? field;
    target?.focus();
}
