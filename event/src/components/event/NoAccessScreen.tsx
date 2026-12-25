"use client";

import { useT } from "@/i18n/useT"
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {signOut} from "@/api/authAPI";
import {getCurrentUser} from "@/api/clientAuth";
import {signInRedirectTarget} from "@/utils/signInRedirect";
import {t} from "@/i18n/t";
import {EventLoading} from "./EventLoading";
import {SignInRedirect} from "./SignInRedirect";
import {EventButton} from "@/components/ui/EventButton";
import {ErrorPage, MainSiteLink} from "./ErrorPage";
import {GuestShell} from "./GuestShell";
import {PlatformFrame} from "./PlatformFrame";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {clearManualDrafts} from "./manage/manualDraft";

// A feature of a visible event the signed-in account has no rights for (403: /manage, /live).
// An event the account cannot see at all is EventUnavailableScreen.
// The error page with code 403, title, one line with the account, and two ways out: another
// account (sign out, then sign in back to this page) or home. `homeHref` defaults to the
// main site, for pages where the event home is the page itself; without the main site setting that "home" is hidden (`/` would be this page).
// The three callers today (live, live bootstrap, manager shell) pass `homeHref="/"`, which stays; the default is for a caller with no event home of its own.
// `homeLabel` names the way out when it is not "home"; `noSwitch` drops the other-account button for a person who does have the panel (a juror on a page that is not theirs).
// It stands under the event's header when the event is given (a person refused here may see it), under the platform's
// otherwise; `framed`: the screen is already inside a frame.
export function NoAccessScreen({title = t("auth.noAccess.title"), homeHref, homeLabel, noSwitch, event, framed}: {title?: string; homeHref?: string; homeLabel?: string; noSwitch?: boolean; event?: PublicEventInfo | null; framed?: boolean}) {
    const t = useT()
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false});
    const [working, setWorking] = useState(false);
    const [failed, setFailed] = useState(false);

    async function switchAccount() {
        setWorking(true);
        setFailed(false);
        try {
            await signOut();
            clearManualDrafts();
            window.location.replace(signInRedirectTarget(window.location.href));
        } catch {
            setFailed(true);
            setWorking(false);
        }
    }

    if (user.isPending) return <EventLoading full label={t("shell.loadingEventFull")} />;
    // The session ended meanwhile: that is a 401 after all.
    if (!user.data) return <SignInRedirect />;
    const screen = <ErrorPage mode="frame" role="alert" code={403} title={title} homeHref={homeHref} platformHome
        text={<>
            {t("auth.noAccess.body", {email: user.data.Email || `${user.data.FirstName} ${user.data.LastName}`.trim()})}
            {failed && <><br />{t("account.signOutFailed")}</>}
        </>}>
        {!noSwitch && <EventButton className="ib-btn ib-btn--primary" type="button" disabled={working} busy={working} busyLabel={t("common.busy.switching")} onClick={() => void switchAccount()}>{t("auth.noAccess.switch")}</EventButton>}
        {homeHref === undefined
            ? <MainSiteLink className="ib-link">{homeLabel ?? t("auth.noAccess.home")}</MainSiteLink>
            : <a className="ib-link" href={homeHref}>{homeLabel ?? t("auth.noAccess.home")}</a>}
    </ErrorPage>;
    if (framed) return screen;
    if (event) return <GuestShell event={event} authenticated>{screen}</GuestShell>;
    return <PlatformFrame homeHref={homeHref}>{screen}</PlatformFrame>;
}
