"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {useQuery} from "@tanstack/react-query";
import type {PublicEventInfo} from "@/types/publicEventInfo";
import {signInHref} from "@/utils/signInRedirect";
import {t} from "@/i18n/t";
import {EventLoading} from "@/components/event/EventLoading";
import {GuestShell} from "@/components/event/GuestShell";
import {SignInRedirect} from "@/components/event/SignInRedirect";
import {SignInWindow} from "./SignInWindow";
import {signInCodeStatus} from "./useCodeSignIn";

// A page that needs a session, opened without one. With entry codes the window opens here; without them (or when
// that cannot be told) the browser goes to the ID sign-in as before.
export function SignInGate({event}: {event: PublicEventInfo}) {
    const router = useRouter();
    const status = useQuery(signInCodeStatus);
    if (status.isPending) return <EventLoading event={event} full label={t("auth.signInRedirect")} />;
    if (!status.data) return <SignInRedirect event={event} />;
    return <GuestShell event={event} authenticated={false}>
        <GateWindow eventID={event.EventID} onClose={() => router.push("/")} />
    </GuestShell>;
}

// Rendered in the browser only; the address (and the join intent in it) is taken once.
function GateWindow({eventID, onClose}: {eventID: string; onClose: () => void}) {
    const [accountHref] = useState(() => signInHref(eventID, window.location.href));
    return <SignInWindow open onClose={onClose} accountHref={accountHref} />;
}
