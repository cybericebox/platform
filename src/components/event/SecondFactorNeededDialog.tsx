"use client";

import {useEffect, useState} from "react";
import {ConfirmDialog} from "@/components/ui/ConfirmDialog";
import {useT} from "@/i18n/useT";
import {openSecurity, registerSecondFactorNeeded} from "@/lib/secondFactorNeeded";
import {idOrigin} from "@/utils/origins";

/** "Add a second factor", with the way to the security of the account on ID. Mounted once, in the root layout. */
export function SecondFactorNeededDialog() {
    const t = useT();
    const [open, setOpen] = useState(false);
    useEffect(() => registerSecondFactorNeeded(() => setOpen(true)), []);
    return <ConfirmDialog open={open} title={t("stepUp.factor.title")} description={t("stepUp.factor.body")}
        cancelLabel={t("stepUp.factor.close")} confirmLabel={t("stepUp.factor.open")} busyLabel={t("stepUp.factor.open")}
        onCancel={() => setOpen(false)} onConfirm={() => {setOpen(false); openSecurity(idOrigin);}} />;
}
