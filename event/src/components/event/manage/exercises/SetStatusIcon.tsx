"use client";

import { useT } from "@/i18n/useT"
import {AlertTriangle, Eye, EyeOff} from "lucide-react";
import {EventTooltip} from "@/components/ui/EventTooltip";
import type {SetStatus} from "./taskRowModel";

const icons = {shown: Eye, hidden: EyeOff, broken: AlertTriangle} as const;

// A set's state as one icon with a tooltip: shown, hidden or cannot work.
// `setName` names the set (task rows in “Groups and order” inherit it).
export function SetStatusIcon({status, setName}: {status: SetStatus; setName?: string}) {
    const t = useT()
    const Icon = icons[status];
    const state = t(`manage.challenges.set.status.${status}`);
    const tip = setName ? t("manage.challenges.set.statusOf", {name: setName, state}) : state;
    return <EventTooltip content={tip}>{id => <span className={`event-set-status is-${status}`} role="img" tabIndex={0} aria-label={tip} aria-describedby={id}><Icon size={16} aria-hidden="true" /></span>}</EventTooltip>;
}
