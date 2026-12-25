"use client";

import {useState, type ReactNode} from "react";
import Image from "next/image";
import {useQuery} from "@tanstack/react-query";
import {UserRound} from "lucide-react";
import {useT} from "@/i18n/useT";
import {BRAND} from "@/i18n/brand";
import crest from "@/styles/assets/crest-128.png";
import {signOut} from "@/api/authAPI";
import {getCatalogAccess, getCurrentUser, profilePictureUrl} from "@/api/clientAuth";
import {InboxButton} from "@/components/user-menus/InboxButton";
import {AccountMenu} from "@/components/user-menus/AccountMenu";
import {accountLinks} from "@/components/user-menus/accountLinks";
import "@/components/user-menus/user-menus.css";
import {FeedbackLink} from "@/components/FeedbackLink";
import {COOKIE_POLICY_HREF} from "@/components/consent/CookieSettingsLink";
import {openConsentSettings} from "@/utils/consent";
import {initials} from "@/utils/initials";
import {adminOrigin, exercisesOrigin, idOrigin} from "@/utils/origins";
import {ErrorFooter, MainSiteLink} from "./ErrorPage";
import {clearManualDrafts} from "./manage/manualDraft";

// The frame of a screen whose event is unknown, or must not be told: the platform's logo, the bell and the account menu
// of a signed-in person. Nothing in it is read from the event, so it is the same for a hidden and a missing one.
export function PlatformFrame({homeHref, children}: {homeHref?: string; children: ReactNode}) {
    const brand = <>
        <Image className="ib-navbar__crest" src={crest} width={32} height={32} alt="" loading="eager" />
        <span className="ib-navbar__name">{BRAND}</span>
    </>;
    return <div className="event-guest-shell">
        <header className="ib-navbar event-navbar event-navbar--no-menu">
            <div className="ib-navbar__bar">
                <MainSiteLink className="ib-navbar__brand">{brand}</MainSiteLink>
                <span className="ib-navbar__brand cfg-main-off">{brand}</span>
                <div className="ib-navbar__nav" />
                <div className="ib-navbar__actions"><PlatformAccount /></div>
            </div>
        </header>
        <main id="main" tabIndex={-1} className="event-guest-main">{children}</main>
        <ErrorFooter platformBrand platformHome homeHref={homeHref} />
    </div>;
}

function PlatformAccount() {
    const t = useT();
    const [failed, setFailed] = useState(false);
    const user = useQuery({queryKey: ["event-current-user"], queryFn: getCurrentUser, retry: false, refetchOnWindowFocus: false});
    const eventOnly = !!user.data?.EventOnly;
    const catalog = useQuery({
        queryKey: ["event-catalog-access"], queryFn: () => getCatalogAccess(),
        enabled: !!user.data && !eventOnly, retry: false, refetchOnWindowFocus: false,
    });
    const account = user.data;
    // a guest, or an account that could not be read, has the logo alone
    if (!account) return null;
    const links = eventOnly ? [] : accountLinks("event", {
        adminTier: account.Role !== "user", catalog: catalog.data === true, returnTo: window.location.href,
    }, {id: idOrigin, admin: adminOrigin, exercises: exercisesOrigin});
    async function leave() {
        setFailed(false);
        try {
            await signOut();
            clearManualDrafts();
            window.location.reload();
        } catch {
            setFailed(true);
        }
    }
    return <>
        {!eventOnly && <InboxButton key={account.ID} />}
        <AccountMenu
            name={`${account.FirstName} ${account.LastName}`.trim() || account.Email}
            detail={eventOnly ? undefined : account.Email}
            picture={profilePictureUrl(account.Picture ?? "") || undefined}
            initials={initials(account.FirstName, account.LastName, account.Email) || <UserRound size={18} />}
            links={links}
            feedback={<FeedbackLink />}
            cookiesHref={COOKIE_POLICY_HREF}
            onCookies={openConsentSettings}
            onSignOut={() => void leave()}
            error={failed ? t("account.signOutFailed") : undefined}
        />
    </>;
}
