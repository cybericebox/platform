"use client";

import { useT } from "@/i18n/useT"
import {useMemo, type FocusEvent} from "react";
import {useQuery} from "@tanstack/react-query";
import {TriangleAlert} from "lucide-react";
import {getManageEmailPresets, type ManageEmailTemplateInput} from "@/api/manageEmailTemplates";
import {EmptyState} from "@/components/ui/EmptyState";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {EmailStylingEditor} from "../EmailStylingEditor";
import {eventBrandColors} from "../notifications/editor/brandColors";
import type {BlockPreset} from "@ui/templates/editor/emailBlocks";
import {ChannelsField} from "@ui/templates/message/ChannelsField";
import {MessageFields, type MessageValue} from "@ui/templates/message/MessageFields";
import {NotificationPreview} from "../notifications/NotificationPreview";
import {useDebounced} from "../notifications/useDebounced";
import {draftUnsupported, previewDraft} from "./broadcastTemplates";
import {broadcastSampleValues, broadcastVariables, emailBodyFilled, emailPreviewInput, emailValidation, inAppPreviewInput, type BroadcastMessage} from "./broadcastModel";

// Which field errors are shown: a field shows its error once it was left or after the form was submitted.
export type FieldVisibility = {
    visible: (field: string) => boolean;
    leave: (field: string) => (event: FocusEvent<HTMLElement>) => void;
};

// The message of a broadcast: the shared form with the Event's variables, checks, shared blocks and letter styling.
// Used by the composer and the broadcast template editor, so a template holds exactly what a broadcast sends.
export function BroadcastMessageFields({event, value, onChange, fields, canLoadPresets, part}: {
    // One channel only, without the choice of channels: a step of the wizard.
    part?: "email" | "inApp";
    event: PublicEventInfo;
    value: BroadcastMessage;
    onChange: (patch: Partial<BroadcastMessage>) => void;
    fields: FieldVisibility;
    canLoadPresets: boolean;
}) {
    const t = useT()
    const eventID = event.EventID;
    const {visible, leave} = fields;
    const presets = useQuery({queryKey: ["event-manage-email-presets", eventID], queryFn: () => getManageEmailPresets(eventID), enabled: value.email && canLoadPresets, refetchOnWindowFocus: false});
    const names = {subject: "Subject", preheader: "Preheader", body: "Body", title: "InAppTitle", inAppBody: "InAppBody", link: "InAppLink"} as const;
    const shared: MessageValue = {email: value.email, inApp: value.inApp, subject: value.Subject, preheader: value.Preheader, body: value.Body, title: value.InAppTitle, inAppBody: value.InAppBody, link: value.InAppLink};

    return <>
        {!part && <ChannelsSection value={value} onChange={onChange}/>}
        <MessageFields value={shared} part={part} variables={broadcastVariables()} presets={(presets.data ?? []) as BlockPreset[]}
            onChange={patch => onChange(Object.fromEntries(Object.entries(patch).map(([key, next]) => [names[key as keyof typeof names] ?? key, next])) as Partial<BroadcastMessage>)}
            onLeave={(field, event) => leave(field)(event)}
            errors={{
                subject: visible("subject") && !value.Subject.trim() ? t("manage.broadcasts.validation.subject") : "",
                body: visible("body") && !emailBodyFilled(value.Body) ? t("manage.broadcasts.validation.body") : "",
                title: visible("title") && !value.InAppTitle.trim() ? t("manage.broadcasts.validation.inAppTitle") : "",
            }}
            emailExtra={<EmailStylingEditor styling={value.Styling} disabled={false} brand={eventBrandColors(event)} onChange={Styling => onChange({Styling})}/>}/>
    </>;
}

// Where the message goes.
export function ChannelsSection({value, onChange}: {value: BroadcastMessage; onChange: (patch: Partial<BroadcastMessage>) => void}) {
    const t = useT()
    return <ChannelsField value={value} onChange={onChange} error={!value.email && !value.inApp ? t("manage.broadcasts.validation.channels") : ""}/>;
}

// The previews of the message as recipients get it (unsupported variables empty), with the warning about them.
export function BroadcastMessagePreview({event, value}: {event: PublicEventInfo; value: BroadcastMessage}) {
    // An unfinished message names what it lacks in place of the preview.
    const t = useT()
    const emailMissing = emailValidation(value);
    const emailInvalid = !!emailMissing;
    const shown = useMemo(() => previewDraft(value), [value]);
    const unsupported = useMemo(() => draftUnsupported(value), [value]);
    const previewKey = useDebounced(value.email && !emailInvalid ? JSON.stringify(emailPreviewInput(shown)) : "");
    const livePreview = useMemo(() => previewKey ? JSON.parse(previewKey) as ManageEmailTemplateInput : null, [previewKey]);
    return <>
        {unsupported.length > 0 && <div className="event-manage-warning" role="note">
            <TriangleAlert size={18} aria-hidden="true" />
            <span>{t("manage.broadcasts.template.unsupportedNames", {names: unsupported.join(", ")})}</span>
        </div>}
        <NotificationPreview email={value.email ? {event, input: livePreview, valid: !emailInvalid, invalidMessage: emailMissing} : undefined}
            inApp={value.inApp ? {template: inAppPreviewInput(shown), values: broadcastSampleValues(event.Name)} : undefined} />
        {!value.email && !value.inApp && <EmptyState kind="notification" compact message={t("manage.broadcasts.validation.channels")} />}
    </>;
}
