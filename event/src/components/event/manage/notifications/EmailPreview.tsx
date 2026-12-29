"use client";

import {EmailPreview as SharedEmailPreview} from "@ui/templates/preview/EmailPreview";
import {useT} from "@/i18n/useT"
import {previewManageEmailTemplate, type ManageEmailTemplateInput} from "@/api/manageEmailTemplates";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {emailPreviewDocument} from "./emailPreviewDocument";

// The shared email preview, rendered by the Event: its logo and colours, sample values.
export function EmailPreview({event, input, valid = true, invalidMessage, fill}: {event: PublicEventInfo; input: ManageEmailTemplateInput | null; valid?: boolean; invalidMessage?: string; fill?: boolean}) {
    const t = useT()
    return <SharedEmailPreview fill={fill} document={emailPreviewDocument}
        loadKey={`${event.EventID}:${input ? JSON.stringify(input) : ""}`}
        load={input && valid ? () => previewManageEmailTemplate(event.EventID, input) : null}
        invalidMessage={invalidMessage || t("manage.email.previewInvalid")}/>;
}
