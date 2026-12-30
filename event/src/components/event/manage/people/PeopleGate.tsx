"use client";

import type {ReactNode} from "react";
import {NoAccessScreen} from "@/components/event/NoAccessScreen";
import {useT} from "@/i18n/useT";
import {useHasKey} from "../managerContext";

// A tab the viewer has no right for has no page either; the right is the one the menu asks for.
export function PeopleGate({need, children}: {need: string; children: ReactNode}) {
    const t = useT()
    const has = useHasKey();
    return has(need) ? children : <NoAccessScreen framed title={t("manage.people.forbidden")} homeHref="/manage" homeLabel={t("manage.nav.now")} noSwitch />;
}
