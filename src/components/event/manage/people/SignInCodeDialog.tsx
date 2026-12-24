"use client";

import { useT } from "@/i18n/useT"
import {getLocale} from "@/utils/language";
import {useCallback, useEffect, useRef, useState} from "react";
import {issueSignInCode, type IssuedSignInCode} from "@/api/entryCode";
import {apiErrorText} from "@/api/apiErrors";
import {DialogModal} from "@/components/event/DialogModal";
import {EventLoading} from "@/components/event/EventLoading";
import {EventLoadError} from "@/components/event/EventLoadError";
import {EventButton} from "@/components/ui/EventButton";
import type {PublicEventInfo} from "@/types/publicEventInfo";

// A new code for one person, shown to be read out or typed by hand: large, in its two groups, with the time it
// lasts until. Nothing here copies it anywhere.
export function SignInCodeDialog({event, userID, name, onClose}: {event: PublicEventInfo; userID: string; name: string; onClose: () => void}) {
    const t = useT()
    const [issued, setIssued] = useState<IssuedSignInCode | null>(null);
    const [error, setError] = useState<unknown>(null);
    const [working, setWorking] = useState(true);
    const asked = useRef(false);

    const issue = useCallback(async () => {
        setWorking(true);
        setError(null);
        try {
            setIssued(await issueSignInCode(event.EventID, userID));
        } catch (failure) {
            setIssued(null);
            setError(failure);
        } finally {setWorking(false);}
    }, [event.EventID, userID]);

    // Opening the window is the request; asking twice would end the first code.
    useEffect(() => {
        if (asked.current) return;
        asked.current = true;
        void issue();
    }, [issue]);

    return <DialogModal open onClose={onClose} title={t("manage.signInCode.dialogTitle")} description={name}>
        <div className="event-signin-issued">
            {issued ? <>
                <p className="event-signin-issued__code">{issued.Code.split("-").map(group => <span key={group}>{group}</span>)}</p>
                <p className="event-signin-issued__until">{t("manage.signInCode.until", {time: new Date(issued.ExpiresAt).toLocaleTimeString(getLocale(), {hour: "2-digit", minute: "2-digit"})})}</p>
            </> : working ? <EventLoading event={event} compact />
                : <EventLoadError message={apiErrorText(error, t("manage.signInCode.issueFailed"))} error={error} onRetry={() => void issue()} compact />}
        </div>
        {issued && <EventButton className="ib-btn" busy={working} busyLabel={t("manage.signInCode.issuing")} onClick={() => void issue()}>{t("manage.signInCode.new")}</EventButton>}
    </DialogModal>;
}
