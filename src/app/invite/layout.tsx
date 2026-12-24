import {EventLanding} from "@/components/event/content/EventLanding";
import type {Metadata} from "next";
import {eventPageMetadata} from "@/utils/pageMetadata";
import {serverT} from "@/i18n/serverT";

export async function generateMetadata(): Promise<Metadata> {
    const t = await serverT();
    return eventPageMetadata(t("invite.title"), {noindex: true});
}

export default function Layout({children}: {children: React.ReactNode}) {
    return <><EventLanding />{children}</>;
}
