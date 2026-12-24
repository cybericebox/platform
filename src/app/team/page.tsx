"use client";

import { useT } from "@/i18n/useT"
import {useEffect} from "react";
import {useRouter} from "next/navigation";
import {EventLoading} from "@/components/event/EventLoading";
import {teamRedirectHref} from "@/components/event/participation/participationModel";

// The team is a tab of “My participation” now; old links and invitations (/team?join=CODE) land there.
export default function Page() {
    const t = useT()
    const router = useRouter();
    useEffect(() => { router.replace(teamRedirectHref(window.location.search)); }, [router]);
    return <EventLoading label={t("participation.loading")} />;
}
