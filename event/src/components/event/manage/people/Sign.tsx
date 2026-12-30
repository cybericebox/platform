"use client";

import type {ButtonHTMLAttributes} from "react";
import type {LucideIcon} from "lucide-react";
import {EventTooltip} from "@/components/ui/EventTooltip";

/** A sign that does something: its name is read out and shown on hover. */
export function Sign({label, icon: Icon, className = "", ...button}: {label: string; icon: LucideIcon} & ButtonHTMLAttributes<HTMLButtonElement>) {
    return <EventTooltip content={label} silent>{() => <button type="button" className={`ib-icon-btn ib-icon-btn--sm ${className}`} aria-label={label} {...button}><Icon size={16} aria-hidden="true" /></button>}</EventTooltip>;
}
