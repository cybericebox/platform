"use client";

import { useT } from "@/i18n/useT"
import {useEffect, useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {getCurrentUser} from "@/api/clientAuth";
import {getEventOpening, type EventOpening} from "@/api/eventOpening";
import {adminOrigin} from "@/utils/origins";
import {momentWords, TimedScene} from "./challenges/StateScene";
import {EventLoading} from "./EventLoading";
import {idOrigin} from "@/utils/origins";
import {signInRedirectTarget} from "@/utils/signInRedirect";
import {clearCachedBrand} from "@/utils/eventBrandCache";
import {ErrorPage} from "./ErrorPage";
import {PlatformFrame} from "./PlatformFrame";
import {SignInWindow} from "./signin/SignInWindow";
import {useCodeSignIn} from "./signin/useCodeSignIn";

// Before its date the site is closed to everybody; a person with a role in the event is told when it opens instead
// of «not found», and whoever may move the date gets the way to the event card.
function EventOpeningScreen({opening}: {opening: EventOpening}) {
    const t = useT()
    const [now] = useState(() => Date.now());
    const title = t("shell.opening.title", momentWords(opening.AvailableFrom, now));
    useEffect(() => {
        document.title = title;
    }, [title]);
    return <PlatformFrame><div className="event-opening">
        <TimedScene kind="before" from={opening.CreatedAt} until={opening.AvailableFrom} countdown title={title} onZero={() => window.location.reload()}>
            {opening.CanChangeDate && <a className="ib-btn" href={`${adminOrigin}/events/${opening.EventID}`}>{t("shell.opening.changeDate")}</a>}
        </TimedScene>
    </div></PlatformFrame>;
}

// The one screen for an event the visitor cannot open: it does not exist, was deleted, is
// unpublished, withdrawn or archived for this visitor, or is private and the visitor has no
// access. The API answers all of these alike, so the screen must not tell them apart, and it
// must not redirect (a redirect would reveal that the event exists). It is the 404 error page in
// the platform's own frame, with no event logo, name, accent or favicon: header and footer carry the platform crest.
// The single way on is a secondary “Sign in” (ID sign-in, return_to = this page), offered only
// while nobody is signed in: a signed-in account, or a failed session check that is not a 401, gets none.
export function EventUnavailableScreen() {
    const t = useT()
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    // Asked only for a signed-in account: a guest gets the plain screen at once.
    const opening = useQuery({queryKey: ["event-opening"], queryFn: getEventOpening, enabled: !!user.data, retry: false, refetchOnWindowFocus: false});
    useEffect(() => {
        document.title = t("shell.eventUnavailable.title");
        clearCachedBrand();
    }, [t]);
    // getCurrentUser answers null for a 401; any other failed answer says nothing about the session,
    // while a request that never got an answer (offline) offers the sign-in.
    const status = (user.error as {status?: unknown} | null)?.status;
    const signedOut = (user.isSuccess && !user.data) || (user.isError && typeof status !== "number");
    const signIn = useCodeSignIn(signedOut);
    if (user.data && opening.isLoading) return <EventLoading full />;
    if (opening.data) return <EventOpeningScreen opening={opening.data} />;
    return <><PlatformFrame><ErrorPage mode="frame" role="alert" platformBrand code={404}
        title={[t("shell.eventUnavailable.line1"), t("shell.eventUnavailable.line2")]}
        text={t("shell.eventUnavailable.body")}>
        {signedOut && /* the return address is known only in the browser, so it is filled on click */
            <a className="ib-btn" href={`${idOrigin}/sign-in`} onClick={e => {e.currentTarget.href = signInRedirectTarget(window.location.href); signIn.onClick(e);}}>{t("account.signIn")}</a>}
    </ErrorPage></PlatformFrame>
    {signIn.accountHref && <SignInWindow open onClose={signIn.close} accountHref={signIn.accountHref} />}
    </>;
}
