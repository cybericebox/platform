"use client";

import {useId, useSyncExternalStore, type ReactNode} from "react";
import {Fold} from "./Fold";
import {useT} from "@/i18n/useT";
import {ManageFieldHelp} from "./ManageFieldLabel";
import "./splitPage.css";

// A settings page drawn as two halves: the choices on the left, what they lead to for the participant on the right.
// fields: the left half is one form of fields, so they stand a field apart, not a group apart.
// controls: the choices that shape the preview itself; they stand above it.
// From this width the preview has its own half; below it a page that asks (`fold`) keeps it as one line.
const WIDE = "(min-width:1100px)";
function useWide() {
    return useSyncExternalStore(change => {const query = window.matchMedia?.(WIDE); query?.addEventListener("change", change); return () => query?.removeEventListener("change", change);},
        () => window.matchMedia?.(WIDE).matches ?? true, () => true);
}

// The title and the preview under it; on a narrow window one folded line.
export function PreviewFold({id, title, labelClassName, children}: {id: string; title: string; labelClassName?: string; children: ReactNode}) {
    const wide = useWide();
    return wide ? <><span className={labelClassName}>{title}</span>{children}</> : <Fold id={id} title={title}>{children}</Fold>;
}

export function SplitPage({children, preview, label, controls, className, fields = false, fold}: {children: ReactNode; preview: ReactNode; label?: string; controls?: ReactNode; className?: string; fields?: boolean; fold?: string}) {
    const t = useT()
    const title = label ?? t("manage.preview.participant");
    return <div className={["event-split", fields && "event-split--fields", className].filter(Boolean).join(" ")}>
        <div className="event-split__fields">{children}</div>
        {preview !== null && <aside className="event-split__preview" aria-label={title}>
            {controls}
            {fold ? <PreviewFold id={fold} title={title} labelClassName="event-split__label"><div className="event-split__stage">{preview}</div></PreviewFold> : <>
                <span className="event-split__label">{title}</span>
                <div className="event-split__stage">{preview}</div>
            </>}
        </aside>}
    </div>;
}

export type Choice<T> = {value: T; label: string; hint?: string; children?: ReactNode};

// One of a few, every option in view. What follows from the chosen one stands under its name, with its `children`; what
// follows from another waits behind "?".
export function ChoiceList<T extends string | number>({legend, required, help, options, value, onChange, disabled, hintsAsHelp, titled = true}: {
    legend: string; /** False where a card above already names the choice. */ titled?: boolean; required?: boolean; help?: ReactNode; options: Choice<T>[]; value: T | null | undefined; onChange: (value: T) => void; disabled?: boolean;
    /** Every description waits under its «?», the chosen one too. */
    hintsAsHelp?: boolean;
}) {
    const t = useT()
    const name = useId();
    return <fieldset className="event-choices" role="radiogroup" aria-label={legend}>
        <legend className={titled ? undefined : "event-manage-visually-hidden"}>{legend}{required && <span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span>}{help}</legend>
        {options.map(option => <div className="event-choices__item" key={option.value}>
            <span className="event-choices__row">
                <label><input type="radio" name={name} checked={value === option.value} onChange={() => onChange(option.value)} disabled={disabled} /><span><b>{option.label}</b>{option.hint && !hintsAsHelp && value === option.value && <small>{option.hint}</small>}</span></label>
                {option.hint && (hintsAsHelp || value !== option.value) && <ManageFieldHelp title={option.label} help={option.hint} />}
            </span>
            {value === option.value && option.children}
        </div>)}
    </fieldset>;
}
