"use client";

import type {ReactNode} from "react";
import {GripVertical} from "lucide-react";
import {useT} from "@/i18n/useT";
import {useSortableItem} from "@/components/ui/Sortable";
import {EventTooltip} from "@/components/ui/EventTooltip";

type Slot = {as: "li" | "section"; className: string; label?: string; children: (grip: ReactNode) => ReactNode};

// A module on the task page that whoever plans the event may drag by its grip; without `id` it is a plain block.
// Phones have no grip: there the menu of the module moves it.
export function ModuleSlot({id, name = "", as: Tag, className, label, children}: Slot & {id?: string; name?: string}) {
    return id ? <DraggedSlot id={id} name={name} as={Tag} className={className} label={label}>{children}</DraggedSlot>
        : <Tag className={className} aria-label={label}>{children(null)}</Tag>;
}

function DraggedSlot({id, name, as: Tag, className, label, children}: Slot & {id: string; name: string}) {
    const t = useT()
    const sortable = useSortableItem(id);
    return <Tag {...sortable.itemProps} className={`${className} is-sortable`} aria-label={label}>{children(
        <EventTooltip content={t("manage.challenges.order.drag")} silent>{() => <button type="button" className="event-module-grip" {...sortable.handleProps} aria-label={t("manage.challenges.order.dragNamed", {name})}><GripVertical size={16} aria-hidden="true" /></button>}</EventTooltip>,
    )}</Tag>;
}
