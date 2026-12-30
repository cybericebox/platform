"use client";

import {InAppPreview as SharedInAppPreview} from "@ui/templates/preview/InAppPreview";
import type {ManageInAppTemplateInput} from "@/api/manageNotifications";

// The shared preview of a message on the site, for an Event's draft and its sample values.
export function InAppPreview({template, values, surface = "inbox"}: {template: ManageInAppTemplateInput; values: Record<string, string>; surface?: "inbox" | "toast"}) {
    return <SharedInAppPreview title={template.Title} body={template.Body} link={template.Link} icon={template.Icon} tone={template.Tone}
        accentColor={template.AccentColor} surface={surface} autoDismissMs={template.AutoDismissMs} actions={template.Actions} previewValues={values}/>;
}
