"use client";

import type {ComponentProps} from "react";
import {NotificationPreview as SharedPreview} from "@ui/templates/preview/NotificationPreview";
import {EmailPreview} from "./EmailPreview";
import {InAppPreview} from "./InAppPreview";

type Props = {email?: ComponentProps<typeof EmailPreview>; inApp?: ComponentProps<typeof InAppPreview>};

/** The same channel switcher for templates, composition and sent messages. */
export function NotificationPreview({email, inApp}: Props) {
    return <SharedPreview email={email && <EmailPreview {...email}/>} inApp={inApp && (surface => <InAppPreview {...inApp} surface={surface}/>)}/>;
}
