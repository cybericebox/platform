"use client";

import { useT } from "@/i18n/useT"
import * as DropdownMenu from "@radix-ui/react-dropdown-menu";
import {ArrowUpCircle, GitFork, MoreHorizontal, Pencil, RotateCcw, Trash2, type LucideIcon} from "lucide-react";
import type {EventExerciseAttachment} from "@/api/manageChallenges";
import {t} from "@/i18n/t";
import type {AttachmentKind} from "./attachmentModel";

export type SetActionKind = "fork" | "update" | "revert" | "detach";
export type RowAction = {
    key: string; label: string; icon: LucideIcon; onSelect?: () => void; href?: string;
    // A disabled action explains itself in its tooltip.
    disabledReason?: string;
    // Removing: danger colour, always last.
    danger?: boolean;
};

// The actions a set offers, in header order.
export function setRowActions({attachment, kind, editURL, broken, onAction}: {
    attachment: Pick<EventExerciseAttachment, "UpdateAvailable">; kind: AttachmentKind; editURL: string | null; broken: boolean;
    onAction: (action: SetActionKind) => void;
}): RowAction[] {
    const actions: RowAction[] = [];
    if (kind === "catalog") actions.push({key: "fork", label: t("manage.exercises.fork"), icon: GitFork, onSelect: () => onAction("fork"),
        disabledReason: broken ? t("manage.challenges.set.forkBroken") : undefined});
    if (editURL) actions.push({key: "edit", label: t("manage.challenges.set.editTip"), icon: Pencil, href: editURL});
    if (attachment.UpdateAvailable) actions.push({key: "update", label: t("manage.challenges.set.update"), icon: ArrowUpCircle, onSelect: () => onAction("update")});
    if (kind === "fork") actions.push({key: "revert", label: t("manage.exercises.revert"), icon: RotateCcw, onSelect: () => onAction("revert")});
    actions.push({key: "detach", label: t("manage.exercises.action.detach.confirm"), icon: Trash2, danger: true, onSelect: () => onAction("detach")});
    return actions;
}

// «⋯» of a module, always in view: the actions by their names, removing last. A disabled one says why under itself.
export function SetActions({attachment, kind, name, editURL, busy, broken = false, onAction}: {
    attachment: EventExerciseAttachment; kind: AttachmentKind; name: string; editURL: string | null; busy: boolean; broken?: boolean;
    onAction: (action: SetActionKind) => void;
}) {
    const t = useT()
    return <DropdownMenu.Root>
        <DropdownMenu.Trigger className="ib-icon-btn ib-icon-btn--sm" type="button" aria-label={t("manage.challenges.set.more", {name})}><MoreHorizontal size={18} aria-hidden="true" /></DropdownMenu.Trigger>
        <DropdownMenu.Portal><DropdownMenu.Content className="ib-listbox event-set-menu" sideOffset={6} align="end" collisionPadding={16}>
            {setRowActions({attachment, kind, editURL, broken, onAction}).map(action => {
                const className = `ib-listbox__opt${action.danger ? " is-danger" : ""}`;
                const body = <><action.icon size={16} aria-hidden="true" /><span>{action.label}{action.disabledReason && <small>{action.disabledReason}</small>}</span></>;
                return action.href
                    ? <DropdownMenu.Item key={action.key} className={className} asChild><a href={action.href}>{body}</a></DropdownMenu.Item>
                    : <DropdownMenu.Item key={action.key} className={className} disabled={busy || !!action.disabledReason} onSelect={action.onSelect}>{body}</DropdownMenu.Item>;
            })}
        </DropdownMenu.Content></DropdownMenu.Portal>
    </DropdownMenu.Root>;
}
