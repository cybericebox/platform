'use client'

import { useT } from "@/i18n/useT"
import "./siteStyles";
import {useEffect} from "react";
import {installChunkRecovery} from "@/lib/chunkRecovery";
import {GeistSans} from "geist/font/sans";
import {GeistMono} from "geist/font/mono";
import {EventErrorScreen} from "@/components/event/EventErrorScreen";
import {CrashFrame} from "@/components/event/CrashFrame";
import {FrameBoundary} from "@/components/event/FrameBoundary";
import {IdentityConfirmDialog} from "@/components/event/IdentityConfirmDialog";
import {SecondFactorNeededDialog} from "@/components/event/SecondFactorNeededDialog";
import {EventActionToaster} from "@/components/ui/EventActionToaster";
import {LanguageProvider} from "@/i18n/LanguageProvider";
import {Providers} from "@/utils/providers";
import {applyTheme, readThemeChoice, resolveTheme} from "@/utils/theme";
import {getLang} from "@/utils/language";

// Root layout failed: this replaces the whole document. It brings the styles, the providers and the saved theme,
// and puts the usual site frame around the error.
export default function GlobalError({error, retry}: {
    error: Error & {digest?: string}
    retry: () => void
}) {
    const t = useT()
    useEffect(() => {
        installChunkRecovery(window).recover(error);
        // hydration keeps a server-rendered data-theme; set the saved theme after mount
        applyTheme(readThemeChoice());
        if (process.env.NODE_ENV !== "production") console.error(error);
    }, [error]);

    // React never runs inline scripts it renders on the client, so the boot script cannot
    // be reused here: the saved theme is resolved while rendering.
    const theme = typeof document === "undefined" ? undefined : resolveTheme(readThemeChoice());

    const screen = <EventErrorScreen onRetry={() => installChunkRecovery(window).retry(error, retry)} page />;

    return (
        <html lang={getLang()} data-theme={theme} className={`${GeistSans.variable} ${GeistMono.variable}`} suppressHydrationWarning>
        <head>
            <title>{t("error.page.title")}</title>
        </head>
        <body className="event-root" suppressHydrationWarning>
        <LanguageProvider lang={getLang()}>
            <Providers>
                <FrameBoundary content={screen}><CrashFrame>{screen}</CrashFrame></FrameBoundary>
                <EventActionToaster />
                <IdentityConfirmDialog />
                <SecondFactorNeededDialog />
            </Providers>
        </LanguageProvider>
        </body>
        </html>
    );
}
