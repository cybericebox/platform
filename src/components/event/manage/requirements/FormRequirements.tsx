"use client";

import {useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useHasKey} from "@/components/event/manage/managerContext";
import {DeliveriesPanel, deliveriesKey} from "./DeliveriesPanel";
import {RulesPanel} from "./RulesPanel";
import "./requirements.css";

// The requirement side of a form: its rules, and who has answered with the decisions on it.
export function FormRequirements({event, formID, canManage}: {event: PublicEventInfo; formID: string; canManage: boolean}) {
    const has = useHasKey();
    const queryClient = useQueryClient();
    const [now] = useState(() => Date.now());
    const running = event.StartTime ? Date.parse(event.StartTime) <= now : false;
    return <div className="requirements">
        <RulesPanel eventID={event.EventID} formID={formID} canManage={canManage && has("event.forms.update")} running={running} onChanged={() => void queryClient.invalidateQueries({queryKey: deliveriesKey(event.EventID, formID), exact: true})} />
        <DeliveriesPanel event={event} formID={formID} canDecide={has("event.requirements.review")} />
    </div>;
}
