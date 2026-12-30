"use client";

import { useT } from "@/i18n/useT"
import {CircleHelp} from "lucide-react";
import {EventTooltip} from "@/components/ui/EventTooltip";

export function ManageFieldLabel({title, help, htmlFor, required = false, helpPlacement = "top"}: {
    title: string; help?: string; htmlFor?: string; required?: boolean; helpPlacement?: "top" | "bottom";
}) {
    const t = useT()
    const content = <>{title}{required && <span className="event-field-required" aria-label={t("manage.fields.requiredField")}>*</span>}</>;
    return <div className="event-brand-field__head">{htmlFor ? <label htmlFor={htmlFor}>{content}</label> : <span>{content}</span>}{help && <ManageFieldHelp title={title} help={help} placement={helpPlacement} />}</div>;
}

// The «?» beside a control that carries its own name (a switch).
export function ManageFieldHelp({title, help, placement = "top"}: {title: string; help: string; placement?: "top" | "bottom"}) {
    const t = useT()
    return <EventTooltip help placement={placement} content={help}>{id => <button className="event-brand-help" type="button" aria-label={t("manage.fields.aboutField", {title})} aria-describedby={id}><CircleHelp size={15} /></button>}</EventTooltip>;
}
