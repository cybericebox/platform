"use client";

import {useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import type {RequirementState} from "@/api/requirements";
import type {PublicEventInfo} from "@/api/publicEventInfo";
import {useHasKey} from "@/components/event/manage/managerContext";
import {DeliveriesPanel, deliveriesKey} from "./DeliveriesPanel";
import {RulesPanel} from "./RulesPanel";
import "./requirements.css";

export type RequirementTab = "rules" | "answers";

// The requirement side of a form, one tab at a time: its rules, or who has answered with the decisions on it.
export function FormRequirements({event, formID, canManage, tab, initialState}: {event: PublicEventInfo; formID: string; canManage: boolean; tab: RequirementTab; initialState?: RequirementState}) {
    const has = useHasKey();
    const queryClient = useQueryClient();
    const [now] = useState(() => Date.now());
    const running = event.StartTime ? Date.parse(event.StartTime) <= now : false;
    return <div className="requirements">
        {tab === "rules" && <RulesPanel eventID={event.EventID} formID={formID} canManage={canManage && has("event.forms.update")} running={running} teamEvent={event.Participation === 1} registrationMode={event.Registration}
            onChanged={() => void queryClient.invalidateQueries({queryKey: deliveriesKey(event.EventID, formID), exact: true})} />}
        {tab === "answers" && <DeliveriesPanel event={event} formID={formID} canDecide={has("event.requirements.review")} initialState={initialState} />}
    </div>;
}
